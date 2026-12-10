import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid return ID");

  try {
    const r = await queryOne<RowDataPacket>(
      `SELECT r.*, o.order_number, u.first_name, u.last_name, u.email, u.phone
       FROM return_requests r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN customers c ON c.id = r.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       WHERE r.id = ? LIMIT 1`,
      [Number(id)]
    );
    if (!r) return notFound("Return request not found");

    const items = await query<RowDataPacket[]>(
      `SELECT rri.*, oi.product_name, oi.unit_price
       FROM return_request_items rri
       JOIN order_items oi ON oi.id = rri.order_item_id
       WHERE rri.return_request_id = ?`,
      [r.id]
    );

    return ok(
      {
        id: Number(r.id),
        returnNumber: r.return_number,
        orderNumber: r.order_number,
        customerName: `${r.first_name || ""} ${r.last_name || ""}`.trim() || "Customer",
        customerEmail: r.email,
        customerPhone: r.phone,
        status: r.status,
        reason: r.reason,
        refundAmount: Number(r.refund_amount || 0),
        createdAt: r.created_at,
        items: items.map((it) => ({
          id: Number(it.id),
          productName: it.product_name,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
        })),
      },
      "Return request details fetched"
    );
  } catch (err) {
    console.error("Admin return detail GET error:", err);
    return serverError("Failed to fetch return details");
  }
}
