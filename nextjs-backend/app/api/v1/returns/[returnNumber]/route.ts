import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ returnNumber: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { returnNumber } = await context.params;
    const row = await queryOne<RowDataPacket>(
      `SELECT r.*, o.order_number
       FROM return_requests r
       JOIN orders o ON o.id = r.order_id
       WHERE UPPER(r.return_number) = UPPER(?) AND r.customer_id = ?
       LIMIT 1`,
      [returnNumber.trim(), ctx.customerId]
    );
    if (!row) return notFound("Return request not found");

    return ok(
      {
        id: Number(row.id),
        returnNumber: row.return_number,
        orderNumber: row.order_number,
        status: row.status,
        reason: row.reason,
        refundAmount: Number(row.refund_amount || 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      "Return request fetched"
    );
  } catch (err) {
    console.error("Get return error:", err);
    return serverError("Failed to fetch return request");
  }
}
