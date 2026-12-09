import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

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
    const inv = await queryOne<RowDataPacket & Record<string, unknown>>(
      `SELECT i.*
       FROM invoices i
       JOIN orders o ON o.id = i.order_id
       WHERE o.order_number = ? AND o.customer_id = ?
       LIMIT 1`,
      [orderNumber, ctx.customerId]
    );

    if (!inv) {
      return notFound("Invoice not found for this order");
    }

    return ok(
      {
        id: Number(inv.id),
        orderId: Number(inv.order_id),
        invoiceNumber: inv.invoice_number,
        invoiceDate: inv.invoice_date,
        customerName: inv.customer_name,
        customerGstin: inv.customer_gstin,
        totalTaxableValue: Number(inv.total_taxable_value),
        totalCgst: Number(inv.total_cgst),
        totalSgst: Number(inv.total_sgst),
        totalIgst: Number(inv.total_igst),
        totalAmount: Number(inv.total_amount),
        discountAmount: Number(inv.discount_amount || 0),
        documentType: inv.document_type,
        pdfUrl: inv.pdf_url,
      },
      "Invoice fetched"
    );
  } catch (err) {
    console.error("Order invoice error:", err);
    return serverError("Failed to fetch invoice");
  }
}
