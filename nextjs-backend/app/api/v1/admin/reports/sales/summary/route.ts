import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

function getPeriodRange(period: string, dateStr: string) {
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T00:00:00.000Z`)
    : new Date();
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const d = anchor.getUTCDate();

  let start: Date;
  let end: Date;

  if (period === "YEARLY") {
    start = new Date(Date.UTC(y, 0, 1, 0, 0, 0));
    end = new Date(Date.UTC(y, 11, 31, 23, 59, 59));
  } else if (period === "MONTHLY") {
    start = new Date(Date.UTC(y, m, 1, 0, 0, 0));
    end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59));
  } else {
    // WEEKLY: 7-day window ending on anchor date (or Monday-Sunday)
    const day = anchor.getUTCDay();
    const diffToMon = (day + 6) % 7;
    start = new Date(Date.UTC(y, m, d - diffToMon, 0, 0, 0));
    end = new Date(Date.UTC(y, m, d - diffToMon + 6, 23, 59, 59));
  }

  return {
    start,
    end,
    formattedDateRange: `${start.toISOString().slice(0, 10)} to ${end
      .toISOString()
      .slice(0, 10)}`,
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const period = (sp.get("period") || "WEEKLY").toUpperCase();
    const dateStr =
      sp.get("date")?.trim() || new Date().toISOString().slice(0, 10);
    const { start, end, formattedDateRange } = getPeriodRange(period, dateStr);

    const rows = await query<RowDataPacket[]>(
      `SELECT o.*, c.first_name, c.last_name, c.email AS cust_email, c.phone AS cust_phone,
              (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id) AS items_count,
              (SELECT GROUP_CONCAT(CONCAT(oi.product_name, ' x', oi.quantity) SEPARATOR ', ') FROM order_items oi WHERE oi.order_id = o.id) AS items_summary
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.created_at >= ? AND o.created_at <= ?
       ORDER BY o.created_at DESC, o.id DESC`,
      [start, end]
    );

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

    const orders = rows.map((o) => {
      const status = String(o.order_status || "");
      const sub = Number(o.total_amount || 0);
      const disc = Number(o.discount_amount || 0);
      const ship = Number(o.delivery_charge || 0);
      const tax = Number(o.tax_amount || 0);
      const grand = Number(o.final_payable_amount || 0);
      const qty = Number(o.items_count || 0);

      if (status === "CANCELLED") cancelledOrders += 1;
      else if (status === "REFUNDED") refundedOrders += 1;
      else if (status === "FAILED") failedOrders += 1;
      else if (status === "PENDING_PAYMENT") pendingOrders += 1;
      else successfulOrders += 1;

      if (status !== "CANCELLED") {
        itemSubtotal += sub;
        customerReceipts += grand;
        totalDiscounts += disc;
        totalShipping += ship;
        totalTax += tax;
        totalUnitsSold += qty;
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
        orderNumber: o.order_number,
        orderDate: dt.toISOString(),
        formattedDate: dt.toISOString().slice(0, 10),
        customerName:
          `${o.first_name || ""} ${o.last_name || ""}`.trim() ||
          String(addr.recipientName || "Customer"),
        customerEmail: o.cust_email || "",
        customerPhone: o.cust_phone || String(addr.phone || ""),
        orderStatus: status,
        paymentStatus: String(o.payment_status || ""),
        paymentMethod: String(o.payment_method || ""),
        itemsCount: qty,
        subtotal: sub,
        discountAmount: disc,
        shippingAmount: ship,
        taxAmount: tax,
        grandTotal: grand,
        refundAmount: 0,
        netAmount: status === "CANCELLED" ? 0 : grand,
        shippingCity: String(addr.city || ""),
        shippingPincode: String(addr.postalCode || ""),
        itemsSummary: String(o.items_summary || ""),
      };
    });

    return ok(
      {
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
        totalRefunds: 0,
        netReceipts: Math.round(customerReceipts * 100) / 100,
        netSales: Math.round(customerReceipts * 100) / 100,
        totalUnitsSold,
        averageOrderValue:
          orders.length > 0
            ? Math.round((customerReceipts / orders.length) * 100) / 100
            : 0,
        orders,
      },
      "Sales report summary fetched"
    );
  } catch (err) {
    console.error("Sales report summary error:", err);
    return serverError("Failed to generate sales report");
  }
}
