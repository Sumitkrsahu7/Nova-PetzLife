import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const PAID_PAYMENT_STATUSES = new Set(["PAID", "CAPTURED", "PARTIALLY_REFUNDED"]);
const EXCLUDED_ORDER_STATUSES = new Set(["CANCELLED", "FAILED", "REFUNDED"]);

/**
 * Computes authoritative Gross Sales from persisted orders, verified payment statuses,
 * and completed refunds (excluding pending, failed, cancelled, and fully refunded orders).
 */
export async function computeVerifiedGrossSales(): Promise<{
  grossSales: number;
  totalRefunded: number;
}> {
  const orderRows = await query<RowDataPacket[]>(
    `SELECT id, order_status, payment_status, final_payable_amount
     FROM orders
     WHERE UPPER(COALESCE(payment_status, '')) IN ('PAID', 'CAPTURED', 'PARTIALLY_REFUNDED')
       AND UPPER(COALESCE(order_status, '')) NOT IN ('CANCELLED', 'FAILED', 'REFUNDED')`
  );

  const refundByOrder = new Map<number, number>();
  try {
    const rRows = await query<RowDataPacket[]>(
      `SELECT order_id, COALESCE(SUM(amount), 0) AS amt
       FROM refunds
       WHERE UPPER(COALESCE(status, '')) IN ('PROCESSED', 'COMPLETED', 'REFUNDED')
       GROUP BY order_id`
    );
    for (const r of rRows) {
      refundByOrder.set(Number(r.order_id), Number(r.amt || 0));
    }
  } catch {
    // refunds table optional in minimal schemas
  }

  let grossSales = 0;
  let totalRefunded = 0;
  for (const o of orderRows) {
    const oid = Number(o.id);
    const payable = Number(o.final_payable_amount || 0);
    const refunded = refundByOrder.get(oid) || 0;
    const retained = Math.max(0, payable - refunded);
    grossSales += retained;
    totalRefunded += Math.min(payable, refunded);
  }

  return {
    grossSales: Math.round(grossSales * 100) / 100,
    totalRefunded: Math.round(totalRefunded * 100) / 100,
  };
}

export function getPeriodRange(period: string, dateStr: string) {
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T00:00:00.000Z`)
    : new Date();
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const d = anchor.getUTCDate();

  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  let startIstMs: number;
  let endIstMs: number;

  if (period === "YEARLY") {
    startIstMs = Date.UTC(y, 0, 1, 0, 0, 0);
    endIstMs = Date.UTC(y, 11, 31, 23, 59, 59, 999);
  } else if (period === "MONTHLY") {
    startIstMs = Date.UTC(y, m, 1, 0, 0, 0);
    endIstMs = Date.UTC(y, m + 1, 0, 23, 59, 59, 999);
  } else {
    const day = anchor.getUTCDay();
    const diffToMon = (day + 6) % 7;
    startIstMs = Date.UTC(y, m, d - diffToMon, 0, 0, 0);
    endIstMs = Date.UTC(y, m, d - diffToMon + 6, 23, 59, 59, 999);
  }

  const start = new Date(startIstMs - IST_OFFSET_MS);
  const end = new Date(endIstMs - IST_OFFSET_MS);

  return {
    start,
    end,
    formattedDateRange: `${new Date(startIstMs).toISOString().slice(0, 10)} to ${new Date(
      endIstMs
    )
      .toISOString()
      .slice(0, 10)} (IST)`,
  };
}

export async function getSalesReportData(periodInput: string, dateInput: string) {
  const period = (periodInput || "WEEKLY").toUpperCase();
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
    ? dateInput
    : new Date().toISOString().slice(0, 10);
  const { start, end, formattedDateRange } = getPeriodRange(period, dateStr);

  const [rows, productRows] = await Promise.all([
    query<RowDataPacket[]>(
      `SELECT o.*, c.first_name, c.last_name, c.email AS cust_email, c.phone AS cust_phone,
              (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id) AS items_count,
              (SELECT GROUP_CONCAT(CONCAT(oi.product_name, ' x', oi.quantity) SEPARATOR ', ') FROM order_items oi WHERE oi.order_id = o.id) AS items_summary
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.created_at >= ? AND o.created_at <= ?
       ORDER BY o.created_at DESC, o.id DESC`,
      [start, end]
    ),
    query<RowDataPacket[]>(
      `SELECT oi.product_name,
              COALESCE(SUM(oi.quantity), 0) AS units_sold,
              COALESCE(SUM(oi.total_price), 0) AS revenue
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at <= ?
         AND o.order_status NOT IN ('CANCELLED', 'PENDING_PAYMENT', 'REFUNDED', 'FAILED')
         AND COALESCE(o.payment_status, 'PENDING') <> 'REFUNDED'
       GROUP BY oi.product_name
       ORDER BY revenue DESC, units_sold DESC
       LIMIT 30`,
      [start, end]
    ),
  ]);

  let successfulOrders = 0;
  let pendingOrders = 0;
  let cancelledOrders = 0;
  let refundedOrders = 0;
  let failedOrders = 0;
  let itemSubtotal = 0;
  let customerReceipts = 0;
  let totalDiscounts = 0;
  let totalShipping = 0;
  let totalTax = 0;
  let totalUnitsSold = 0;
  let totalRefunds = 0;

  const refundByOrder = new Map<number, number>();
  try {
    const rRows = await query<RowDataPacket[]>(
      `SELECT order_id, COALESCE(SUM(amount), 0) AS amt
       FROM refunds
       WHERE UPPER(COALESCE(status, '')) IN ('PROCESSED', 'COMPLETED', 'REFUNDED')
       GROUP BY order_id`
    );
    for (const r of rRows) {
      refundByOrder.set(Number(r.order_id), Number(r.amt || 0));
    }
  } catch {
    // optional refunds table
  }

  const orders = rows.map((o) => {
    const oid = Number(o.id);
    const status = String(o.order_status || "").toUpperCase();
    const payStatus = String(o.payment_status || "").toUpperCase();
    const sub = Number(o.total_amount || 0);
    const disc = Number(o.discount_amount || 0);
    const ship = Number(o.delivery_charge || 0);
    const tax = Number(o.tax_amount || 0);
    const grand = Number(o.final_payable_amount || 0);
    const qty = Number(o.items_count || 0);
    const refundedAmt =
      payStatus === "REFUNDED" || status === "REFUNDED"
        ? grand
        : Math.min(grand, refundByOrder.get(oid) || 0);
    const isPaidVerified =
      PAID_PAYMENT_STATUSES.has(payStatus) && !EXCLUDED_ORDER_STATUSES.has(status);
    const retainedAmount = isPaidVerified ? Math.max(0, grand - refundedAmt) : 0;

    if (status === "CANCELLED") cancelledOrders += 1;
    else if (status === "REFUNDED" || payStatus === "REFUNDED") refundedOrders += 1;
    else if (status === "FAILED" || payStatus === "FAILED") failedOrders += 1;
    else if (status === "PENDING_PAYMENT" || payStatus === "PENDING") pendingOrders += 1;
    else successfulOrders += 1;

    if (isPaidVerified) {
      itemSubtotal += sub;
      customerReceipts += retainedAmount;
      totalDiscounts += disc;
      totalShipping += ship;
      totalTax += tax;
      totalUnitsSold += qty;
      totalRefunds += refundedAmt;
    } else if (status === "REFUNDED" || payStatus === "REFUNDED") {
      totalRefunds += refundedAmt;
    }

    let addr: Record<string, unknown> = {};
    try {
      if (o.delivery_address_json) {
        addr = JSON.parse(String(o.delivery_address_json));
      }
    } catch {
      addr = {};
    }

    const dt = new Date(o.created_at as string | Date);
    return {
      orderId: Number(o.id),
      orderNumber: String(o.order_number || ""),
      orderDate: dt.toISOString(),
      formattedDate: dt.toISOString().slice(0, 10),
      customerName:
        `${o.first_name || ""} ${o.last_name || ""}`.trim() ||
        String(addr.recipientName || "Customer"),
      customerEmail: String(o.cust_email || ""),
      customerPhone: String(o.cust_phone || addr.phone || ""),
      orderStatus: status,
      paymentStatus: String(o.payment_status || ""),
      paymentMethod: String(o.payment_method || ""),
      itemsCount: qty,
      subtotal: sub,
      discountAmount: disc,
      shippingAmount: ship,
      taxAmount: tax,
      grandTotal: grand,
      refundAmount: Math.round(refundedAmt * 100) / 100,
      netAmount: Math.round(retainedAmount * 100) / 100,
      shippingCity: String(addr.city || ""),
      shippingPincode: String(addr.postalCode || ""),
      itemsSummary: String(o.items_summary || ""),
    };
  });

  const productBreakdown = productRows.map((p) => ({
    productName: String(p.product_name || "Product"),
    unitsSold: Number(p.units_sold || 0),
    revenue: Math.round(Number(p.revenue || 0) * 100) / 100,
  }));

  return {
    period,
    queryDate: dateStr,
    startInstant: start.toISOString(),
    endInstant: end.toISOString(),
    formattedDateRange,
    totalOrders: orders.length,
    successfulOrders,
    pendingOrders,
    cancelledOrders,
    refundedOrders,
    failedOrders,
    itemSubtotal: Math.round(itemSubtotal * 100) / 100,
    customerReceipts: Math.round(customerReceipts * 100) / 100,
    grossSales: Math.round(itemSubtotal * 100) / 100,
    totalDiscounts: Math.round(totalDiscounts * 100) / 100,
    totalShipping: Math.round(totalShipping * 100) / 100,
    totalTax: Math.round(totalTax * 100) / 100,
    totalRefunds: Math.round(totalRefunds * 100) / 100,
    netReceipts: Math.round(customerReceipts * 100) / 100,
    netSales: Math.round(customerReceipts * 100) / 100,
    totalUnitsSold,
    averageOrderValue:
      orders.length > 0
        ? Math.round((customerReceipts / orders.length) * 100) / 100
        : 0,
    orders,
    productBreakdown,
  };
}
