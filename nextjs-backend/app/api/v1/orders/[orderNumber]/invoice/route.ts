import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool, query, queryOne } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import type { RowDataPacket } from "mysql2/promise";

function numberToIndianWords(amount: number): string {
  const whole = Math.round(amount);
  return `Rupees ${whole.toLocaleString("en-IN")} Only`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const order = await queryOne<RowDataPacket & Record<string, unknown>>(
      `SELECT o.*, c.first_name, c.last_name, c.email AS cust_email, c.phone AS cust_phone
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.order_number = ? AND o.customer_id = ?
       LIMIT 1`,
      [orderNumber, ctx.customerId]
    );

    if (!order) {
      return notFound("Order not found");
    }

    let inv = await queryOne<RowDataPacket & Record<string, unknown>>(
      "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
      [order.id]
    );

    if (!inv) {
      const conn = await pool.getConnection();
      try {
        const custName =
          `${order.first_name || ""} ${order.last_name || ""}`.trim() ||
          `${ctx.user.firstName} ${ctx.user.lastName}`.trim();
        await ensureInvoiceForOrder(conn, Number(order.id), custName);
      } finally {
        conn.release();
      }
      inv = await queryOne<RowDataPacket & Record<string, unknown>>(
        "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
        [order.id]
      );
    }

    const [items, shop] = await Promise.all([
      query<RowDataPacket[]>(
        "SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC",
        [order.id]
      ),
      queryOne<RowDataPacket>(
        "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
      ),
    ]);

    let addr: Record<string, unknown> = {};
    try {
      if (order.delivery_address_json) {
        addr = JSON.parse(String(order.delivery_address_json));
      }
    } catch {
      addr = {};
    }

    const formattedAddress = [
      addr.addressLine1,
      addr.addressLine2,
      addr.landmark ? `Near ${addr.landmark}` : null,
      addr.city,
      addr.state,
      addr.postalCode,
    ]
      .filter(Boolean)
      .join(", ");

    const finalPayable = Number(order.final_payable_amount || 0);
    const totalTaxable = Number(inv?.total_taxable_value || finalPayable);
    const totalCgst = Number(inv?.total_cgst || 0);
    const totalSgst = Number(inv?.total_sgst || 0);
    const totalIgst = Number(inv?.total_igst || 0);

    return ok(
      {
        storeName: shop?.shop_name || "NOVA PETZLIFE",
        storeAddress:
          shop?.address_line ||
          "Kuravankonam Junction, Kuravankonam Ambalamukku Rd",
        storeCity: shop?.city || "Thiruvananthapuram",
        storeState: shop?.state || "Kerala",
        storeStateCode: "32",
        storePinCode: shop?.pin_code || "695003",
        storeGstin: process.env.STORE_GSTIN || "",
        storePhone: process.env.STORE_PHONE || "+91 98765 43200",
        invoiceNumber:
          inv?.invoice_number || `INV-${order.order_number}`,
        invoiceDate: inv?.invoice_date || order.created_at,
        orderNumber: order.order_number,
        orderDate: order.created_at,
        paymentMethod: order.payment_method,
        paymentStatus: order.payment_status,
        deliverySlot: order.delivery_slot || "Standard Local Delivery",
        placeOfSupply: "Kerala (32)",
        reverseCharge: "No",
        customerName:
          inv?.customer_name ||
          String(addr.recipientName || "") ||
          `${order.first_name || ""} ${order.last_name || ""}`.trim(),
        customerPhone:
          String(addr.phone || order.cust_phone || ""),
        customerEmail: String(order.cust_email || ctx.user.email || ""),
        deliveryAddress: formattedAddress,
        items: items.map((it, idx) => ({
          itemNumber: idx + 1,
          productName: it.product_name,
          brandName: it.brand_name || "Novapetz",
          sku: it.sku,
          hsnCode: it.hsn_code || "2309",
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
          taxableAmount: Number(it.total_price),
          cgstRate: Number(it.tax_rate || 0) / 2,
          cgstAmount: Number(it.tax_amount || 0) / 2,
          sgstRate: Number(it.tax_rate || 0) / 2,
          sgstAmount: Number(it.tax_amount || 0) / 2,
          grossTotal: Number(it.total_price),
          returnPolicySummary: "7-Day Return Policy",
        })),
        totalTaxableValue: totalTaxable,
        totalCgst,
        totalSgst,
        totalIgst,
        discountAmount: Number(order.discount_amount || 0),
        deliveryCharge: Number(order.delivery_charge || 0),
        codFee: Number(order.cod_fee || 0),
        grandTotal: Number(order.total_amount || finalPayable),
        finalPayableAmount: finalPayable,
        amountInWords: numberToIndianWords(finalPayable),
        documentType: inv?.document_type || "ORDER_RECEIPT",
      },
      "Invoice fetched"
    );
  } catch (err) {
    console.error("Order invoice error:", err);
    return serverError("Failed to fetch invoice");
  }
}
