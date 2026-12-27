import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool } from "@/lib/db";
import { ALLOWED_ORDER_STATUS_INPUTS, normalizeOrderStatus } from "@/lib/order-status";
import {
  consumeOrderBatchReservations,
  releaseOrderStockWithFefo,
} from "@/lib/inventory-batches";
import type { RowDataPacket } from "mysql2/promise";

const statusSchema = z
  .object({
    status: z.enum(ALLOWED_ORDER_STATUS_INPUTS).optional(),
    newStatus: z.enum(ALLOWED_ORDER_STATUS_INPUTS).optional(),
    reason: z.string().max(255).optional().nullable(),
    deliveryOtp: z.string().max(20).optional().nullable(),
  })
  .refine((d) => Boolean(d.status || d.newStatus), {
    message: "Order status is required",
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

    const prevStatus = String(rows[0].order_status);
    const requestedStatus = (parsed.data.status || parsed.data.newStatus) as string;
    const nextStatus = normalizeOrderStatus(requestedStatus);

    const terminalStatuses = new Set(["CANCELLED", "DELIVERED", "REFUNDED"]);
    if (prevStatus !== nextStatus && terminalStatuses.has(prevStatus)) {
      await conn.rollback();
      return badRequest(`Cannot transition order from ${prevStatus} to ${nextStatus}`);
    }

    await conn.execute(
      "UPDATE orders SET order_status = ?, updated_at = NOW() WHERE id = ?",
      [nextStatus, Number(id)]
    );

    if (prevStatus !== "CANCELLED" && nextStatus === "CANCELLED") {
      await releaseOrderStockWithFefo(conn, Number(id));
    } else if (prevStatus !== "DELIVERED" && nextStatus === "DELIVERED") {
      await consumeOrderBatchReservations(conn, Number(id));
    }

    await conn.execute(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        Number(id),
        prevStatus,
        nextStatus,
        auth.user.email,
        parsed.data.reason || "Updated by admin",
      ]
    );

    await conn.commit();
    return ok(
      { id: Number(id), previousStatus: prevStatus, newStatus: nextStatus },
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
