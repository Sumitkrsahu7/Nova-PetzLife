import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  fail,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { createRazorpayGatewayOrder } from "@/lib/razorpay";
import type { RowDataPacket } from "mysql2/promise";

const createOrderSchema = z.object({
  orderNumber: z.string().min(1).max(50),
});

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, "payment-create-order", 15, 60_000);
  if (!rl.allowed) {
    return fail("Too many payment order requests. Please wait.", 429);
  }
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("orderNumber is required");
    }

    const order = await queryOne<
      RowDataPacket & {
        id: number;
        order_number: string;
        customer_id: number;
        final_payable_amount: string | number;
        payment_status: string;
      }
    >(
      "SELECT id, order_number, customer_id, final_payable_amount, payment_status FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
      [parsed.data.orderNumber.trim(), ctx.customerId]
    );

    if (!order) {
      return notFound("Order not found");
    }
    if (order.payment_status === "PAID") {
      return badRequest("Order is already paid");
    }

    const amount = Number(order.final_payable_amount);
    const gwOrder = await createRazorpayGatewayOrder({
      amountInRupees: amount,
      receipt: order.order_number,
    });

    await execute(
      `INSERT INTO payments (order_id, gateway_order_id, amount, currency, status, method, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'CREATED', 'RAZORPAY', NOW(), NOW())`,
      [order.id, gwOrder.gatewayOrderId, amount, gwOrder.currency]
    );

    return ok(
      {
        orderNumber: order.order_number,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountPaise: gwOrder.amountPaise,
        currency: gwOrder.currency,
        keyId: gwOrder.keyId,
      },
      "Razorpay order created"
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "RAZORPAY_NOT_CONFIGURED") {
      return serverError("Payment gateway is not configured on the server");
    }
    if (msg === "RAZORPAY_GATEWAY_ERROR") {
      return serverError("Unable to communicate with payment gateway");
    }
    console.error("Create Razorpay order error:", err);
    return serverError("Failed to create payment order");
  }
}
