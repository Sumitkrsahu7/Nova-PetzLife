import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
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
    const order = await queryOne<RowDataPacket>(
      "SELECT id, order_number, order_status, created_at FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
      [orderNumber.trim(), ctx.customerId]
    );
    if (!order) return notFound("Order not found");

    const items = await query<RowDataPacket[]>(
      "SELECT id, product_id, product_name, quantity, unit_price, total_price FROM order_items WHERE order_id = ?",
      [order.id]
    );

    const eligible = ["DELIVERED", "COMPLETED"].includes(String(order.order_status));
    return ok(
      {
        orderNumber: order.order_number,
        eligible,
        reason: eligible
          ? "Eligible for 7-day return"
          : `Order is currently ${order.order_status}. Returns open after delivery.`,
        items: items.map((it) => ({
          orderItemId: Number(it.id),
          productId: Number(it.product_id),
          productName: it.product_name,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
          eligible,
        })),
      },
      "Return eligibility checked"
    );
  } catch (err) {
    console.error("Return eligibility error:", err);
    return serverError("Failed to check return eligibility");
  }
}
