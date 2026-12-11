import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const statusSchema = z.object({
  status: z.enum([
    "PENDING_PAYMENT",
    "CONFIRMED",
    "PACKED",
    "DISPATCHED",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  reason: z.string().max(255).optional().nullable(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "ORDER_EDIT",
    "MANAGE_ORDERS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid order ID");

  const body = await request.json().catch(() => null);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid order status");

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<
      (RowDataPacket & { id: number; order_status: string })[]
    >("SELECT id, order_status FROM orders WHERE id = ? LIMIT 1 FOR UPDATE", [
      Number(id),
    ]);

    if (rows.length === 0) {
      await conn.rollback();
      return notFound("Order not found");
    }

    const prevStatus = rows[0].order_status;
    await conn.execute(
      "UPDATE orders SET order_status = ?, updated_at = NOW() WHERE id = ?",
      [parsed.data.status, Number(id)]
    );
    await conn.execute(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        Number(id),
        prevStatus,
        parsed.data.status,
        auth.user.email,
        parsed.data.reason || "Updated by admin",
      ]
    );

    await conn.commit();
    return ok(
      { id: Number(id), previousStatus: prevStatus, newStatus: parsed.data.status },
      "Order status updated"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin order status error:", err);
    return serverError("Failed to update order status");
  } finally {
    conn.release();
  }
}
