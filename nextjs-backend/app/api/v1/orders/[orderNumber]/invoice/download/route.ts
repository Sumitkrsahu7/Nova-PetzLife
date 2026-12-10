import { NextRequest, NextResponse } from "next/server";
import { notFound, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function buildSimplePdf(lines: string[]): Buffer {
  const contentOps = [
    "BT",
    "/F1 11 Tf",
    "45 780 Td",
    "16 TL",
    ...lines.map((ln, idx) =>
      idx === 0 ? `(${pdfEscape(ln)}) Tj` : `T* (${pdfEscape(ln)}) Tj`
    ),
    "ET",
  ].join("\n");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(contentOps, "utf8")} >>\nstream\n${contentOps}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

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
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const order = await queryOne<RowDataPacket & Record<string, unknown>>(
      `SELECT o.*, c.first_name, c.last_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.order_number = ? AND o.customer_id = ?
       LIMIT 1`,
      [orderNumber, ctx.customerId]
    );
    if (!order) return notFound("Order not found");

    const [inv, items, shop] = await Promise.all([
      queryOne<RowDataPacket>(
        "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
        [order.id]
      ),
      query<RowDataPacket[]>(
        `SELECT oi.*, p.name AS joined_product_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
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

    const lines: string[] = [
      `${shop?.shop_name || "NOVA PETZLIFE"} - ORDER RECEIPT`,
      "============================================================",
      `Receipt / Invoice No : ${invoiceNo}`,
      `Order Number         : ${order.order_number}`,
      `Order Date (IST)     : ${formatIst(order.created_at)}`,
      `Payment              : ${order.payment_method} (${order.payment_status})`,
      `Customer             : ${custName}`,
      "------------------------------------------------------------",
      "ITEM                          QTY    UNIT(INR)    TOTAL(INR)",
      "------------------------------------------------------------",
    ];

    for (const it of items) {
      const name = String(
        it.product_name || it.joined_product_name || "Item"
      ).slice(0, 28);
      const qty = String(Number(it.quantity || 1));
      const unit = Number(it.unit_price || 0).toFixed(2);
      const total = Number(
        it.total_price ?? Number(it.unit_price || 0) * Number(it.quantity || 1)
      ).toFixed(2);
      lines.push(
        `${name.padEnd(30)}${qty.padStart(3)}    ${unit.padStart(9)}    ${total.padStart(10)}`
      );
    }

    lines.push(
      "------------------------------------------------------------",
      `Subtotal             : INR ${Number(order.total_amount || 0).toFixed(2)}`,
      `Discount             : -INR ${Number(order.discount_amount || 0).toFixed(2)}`,
      `Delivery Charge      : INR ${Number(order.delivery_charge || 0).toFixed(2)}`,
      `COD Fee              : INR ${Number(order.cod_fee || 0).toFixed(2)}`,
      `FINAL PAYABLE        : INR ${Number(order.final_payable_amount || 0).toFixed(2)}`,
      "============================================================",
      "Thank you for shopping with Nova PetzLife!"
    );

    const pdfBuf = buildSimplePdf(lines);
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
