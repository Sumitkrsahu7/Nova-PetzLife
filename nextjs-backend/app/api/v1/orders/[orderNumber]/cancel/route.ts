import { NextRequest } from "next/server";
import {
  badRequest,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const body = await request.json().catch(() => ({}));
    const reason = String(body?.reason || "Cancelled by customer").slice(0, 255);

    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, order_status FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
      [orderNumber.trim(), ctx.customerId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return notFound("Order not found");
    }

    const order = rows[0];
    if (!["PENDING", "CONFIRMED", "PROCESSING"].includes(String(order.order_status))) {
      await conn.rollback();
      return badRequest(`Order cannot be cancelled in ${order.order_status} status`);
    }

    await conn.execute(
      "UPDATE orders SET order_status = 'CANCELLED', updated_at = NOW() WHERE id = ?",
      [order.id]
    );
    await conn.execute(
      `INSERT INTO order_status_history (order_id, status, notes, created_at)
       VALUES (?, 'CANCELLED', ?, NOW())`,
      [order.id, reason]
    );

    const [items] = await conn.query<RowDataPacket[]>(
      "SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?",
      [order.id]
    );
    for (const it of items) {
      if (it.variant_id) {
        await conn.execute(
          "UPDATE product_variants SET available_stock = available_stock + ? WHERE id = ?",
          [it.quantity, it.variant_id]
        );
      } else {
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock + ? WHERE product_id = ?",
          [it.quantity, it.product_id]
        );
      }
    }

    await conn.commit();
    return ok({ orderNumber, orderStatus: "CANCELLED" }, "Order cancelled successfully");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Customer order cancel error:", err);
    return serverError("Failed to cancel order");
  } finally {
    conn.release();
  }
}
