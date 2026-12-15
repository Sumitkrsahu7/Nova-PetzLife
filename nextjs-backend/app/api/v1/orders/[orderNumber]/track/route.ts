import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { query, queryOne } from "@/lib/db";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  const rl = await checkRateLimitDistributed(request, "order-track", 30, 60_000);
  if (!rl.allowed) {
    return fail("Too many tracking requests. Please wait before trying again.", 429);
  }
  try {
    const { orderNumber } = await context.params;
    const trimmedOrderNumber = orderNumber.trim();
    if (!/^[A-Za-z0-9_-]{4,50}$/.test(trimmedOrderNumber)) {
      return badRequest("Invalid order number format");
    }
    const order = await queryOne<RowDataPacket & Record<string, unknown>>(
      `SELECT id, order_number, order_status, payment_status, payment_method,
              delivery_slot, shop_distance_km, created_at, updated_at
       FROM orders
       WHERE order_number = ?
       LIMIT 1`,
      [trimmedOrderNumber]
    );

    if (!order) {
      return notFound("Order not found");
    }

    const history = await query<RowDataPacket[]>(
      `SELECT previous_status, new_status, reason, created_at
       FROM order_status_history
       WHERE order_id = ?
       ORDER BY created_at ASC, id ASC`,
      [order.id]
    );

    // Public tracking intentionally omits customer PII (name, phone, street address)
    return ok(
      {
        orderNumber: order.order_number,
        orderStatus: order.order_status,
        paymentStatus: order.payment_status,
        paymentMethod: order.payment_method,
        deliverySlot: order.delivery_slot,
        shopDistanceKm:
          order.shop_distance_km !== null
            ? Number(order.shop_distance_km)
            : null,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
        statusHistory: history.map((h) => ({
          previousStatus: h.previous_status,
          newStatus: h.new_status,
          reason: h.reason,
          createdAt: h.created_at,
        })),
      },
      "Order tracking fetched"
    );
  } catch (err) {
    console.error("Track order error:", err);
    return serverError("Failed to track order");
  }
}
