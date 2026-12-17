import { NextRequest, NextResponse } from "next/server";
import { fail, notFound, serverError, unauthorized } from "@/lib/api-response";
import { hasAnyPermission, isAdminUser } from "@/lib/auth";
import { resolveCartContext } from "@/lib/cart";
import { pool, query, queryOne } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import { buildMultiPageA4Pdf, wrapText } from "@/lib/pdf-builder";
import type { RowDataPacket } from "mysql2/promise";

function formatIst(val: unknown): string {
  const dt = val ? new Date(String(val)) : new Date();
  if (Number.isNaN(dt.getTime())) return "-";
  return dt.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user) {
      return unauthorized("Authentication required");
    }

    const isAdmin = isAdminUser(ctx.user);
    if (isAdmin) {
      if (!hasAnyPermission(ctx.user, ["ORDER_VIEW", "ORDER_EDIT", "MANAGE_ORDERS"])) {
        return fail("You do not have permission to download order receipts", 403);
      }
    } else if (ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const order = await queryOne<RowDataPacket & Record<string, unknown>>(
      isAdmin
        ? `SELECT o.*, c.first_name, c.last_name
           FROM orders o
           LEFT JOIN customers c ON c.id = o.customer_id
           WHERE o.order_number = ?
           LIMIT 1`
        : `SELECT o.*, c.first_name, c.last_name
           FROM orders o
           LEFT JOIN customers c ON c.id = o.customer_id
           WHERE o.order_number = ? AND o.customer_id = ?
           LIMIT 1`,
      isAdmin ? [orderNumber] : [orderNumber, ctx.customerId]
    );
    if (!order) return notFound("Order not found");

    let inv = await queryOne<RowDataPacket>(
      "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
      [order.id]
    );

    if (!inv) {
      const conn = await pool.getConnection();
      try {
        const custName =
          `${order.first_name || ""} ${order.last_name || ""}`.trim() || "Customer";
        await ensureInvoiceForOrder(conn, Number(order.id), custName);
      } finally {
        conn.release();
      }
      inv = await queryOne<RowDataPacket>(
        "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
        [order.id]
      );
    }

    const [items, shop] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT oi.*, p.name AS joined_product_name, pv.variant_name AS joined_variant_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN product_variants pv ON pv.id = oi.variant_id
         WHERE oi.order_id = ? ORDER BY oi.id ASC`,
        [order.id]
      ),
      queryOne<RowDataPacket>(
        "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
      ),
    ]);

    const invoiceNo = String(inv?.invoice_number || `INV-${order.order_number}`);
    const custName =
      String(inv?.customer_name || "") ||
      `${order.first_name || ""} ${order.last_name || ""}`.trim() ||
      "Customer";

    let addrText = "";
    try {
      if (order.delivery_address_json) {
        const a = JSON.parse(String(order.delivery_address_json));
        addrText = [a.addressLine1, a.city, a.state, a.postalCode].filter(Boolean).join(", ");
      }
    } catch {}

    const gstinLine = process.env.STORE_GSTIN
      ? [`Supplier GSTIN       : ${process.env.STORE_GSTIN}`]
      : [];
    const placeOfSupply =
      order.place_of_supply || `${shop?.state || "Kerala"} (32)`;

    const lines: string[] = [
      `${shop?.shop_name || "NOVA PETZLIFE"} - ${process.env.STORE_GSTIN ? "TAX INVOICE" : "ORDER RECEIPT"}`,
      ...wrapText(
        `${shop?.address_line || "Kuravankonam"}, ${shop?.city || "Thiruvananthapuram"}, ${shop?.state || "Kerala"} - ${shop?.pin_code || "695003"}`,
        74
      ),
      ...gstinLine,
      "==========================================================================",
      `Invoice / Receipt No : ${invoiceNo}`,
      `Order Number         : ${order.order_number}`,
      `Order Date (IST)     : ${formatIst(order.created_at)}`,
      `Place of Supply      : ${placeOfSupply}`,
      `Payment              : ${order.payment_method} (${order.payment_status})`,
      `Customer             : ${custName}`,
      ...(addrText ? wrapText(`Delivery Address     : ${addrText}`, 74) : []),
      "--------------------------------------------------------------------------",
      "#   ITEM (HSN)                            QTY    TAXABLE      TOTAL(INR)",
      "--------------------------------------------------------------------------",
    ];

    items.forEach((it, idx) => {
      const hsnLabel = it.hsn_code ? ` [HSN:${it.hsn_code}]` : "";
      const fullName = `${it.product_name || it.joined_product_name || "Item"}${it.joined_variant_name ? ` (${it.joined_variant_name})` : ""}${hsnLabel}`;
      const wrapped = wrapText(fullName, 38);
      const qty = String(Number(it.quantity || 1));
      const taxable = Number(
        it.taxable_amount ?? it.total_price ?? Number(it.unit_price || 0) * Number(it.quantity || 1)
      ).toFixed(2);
      const total = Number(
        it.total_price ?? Number(it.unit_price || 0) * Number(it.quantity || 1)
      ).toFixed(2);

      lines.push(
        `${String(idx + 1).padEnd(4)}${wrapped[0].padEnd(40)}${qty.padStart(3)}  ${taxable.padStart(9)}  ${total.padStart(10)}`
      );
      for (let k = 1; k < wrapped.length; k++) {
        lines.push(`    ${wrapped[k]}`);
      }
    });

    const totalTaxable = Number(inv?.total_taxable_value ?? Math.max(0, Number(order.final_payable_amount || 0) - Number(order.tax_amount || 0)));
    const totalCgst = Number(inv?.total_cgst ?? order.total_cgst ?? 0);
    const totalSgst = Number(inv?.total_sgst ?? order.total_sgst ?? 0);
    const totalIgst = Number(inv?.total_igst ?? order.total_igst ?? 0);

    lines.push(
      "--------------------------------------------------------------------------",
      `Subtotal             : INR ${Number(order.total_amount || 0).toFixed(2)}`,
      `Discount             : -INR ${Number(order.discount_amount || 0).toFixed(2)}`,
      `Taxable Value        : INR ${totalTaxable.toFixed(2)}`,
      ...(totalCgst > 0 ? [`CGST                 : INR ${totalCgst.toFixed(2)}`] : []),
      ...(totalSgst > 0 ? [`SGST                 : INR ${totalSgst.toFixed(2)}`] : []),
      ...(totalIgst > 0 ? [`IGST                 : INR ${totalIgst.toFixed(2)}`] : []),
      `Delivery Charge      : INR ${Number(order.delivery_charge || 0).toFixed(2)}`,
      ...(Number(order.cod_fee || 0) > 0
        ? [`COD Fee              : INR ${Number(order.cod_fee || 0).toFixed(2)}`]
        : []),
      `FINAL PAYABLE        : INR ${Number(order.final_payable_amount || 0).toFixed(2)}`,
      "==========================================================================",
      "Thank you for shopping with Nova PetzLife!"
    );

    const pdfBuf = buildMultiPageA4Pdf(lines);
    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Invoice-${invoiceNo}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Invoice PDF download error:", err);
    return serverError("Failed to generate invoice PDF");
  }
}
