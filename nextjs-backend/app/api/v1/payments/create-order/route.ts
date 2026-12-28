import crypto from "crypto";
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
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import {
  createRazorpayGatewayOrder,
  createSimulatedOrderToken,
  isRazorpayConfigured,
  isRazorpaySimulationEnabled,
} from "@/lib/razorpay";
import type { RowDataPacket } from "mysql2/promise";

const createOrderSchema = z.object({
  orderNumber: z.string().min(1).max(50),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "payment-create-order", 15, 60_000);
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
        order_status: string;
        customer_name: string | null;
        customer_email: string | null;
        customer_phone: string | null;
      }
    >(
      `SELECT o.id, o.order_number, o.customer_id, o.final_payable_amount, o.payment_status, o.order_status,
              CONCAT_WS(' ', c.first_name, c.last_name) AS customer_name,
              c.email AS customer_email,
              c.phone AS customer_phone
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.order_number = ? AND o.customer_id = ?
       LIMIT 1`,
      [parsed.data.orderNumber.trim(), ctx.customerId]
    );

    if (!order) {
      return notFound("Order not found");
    }
    if (order.payment_status === "PAID") {
      return badRequest("Order is already paid");
    }
    if (order.order_status === "CANCELLED" || order.order_status === "REFUNDED") {
      return badRequest("Cannot create payment for a cancelled order");
    }

    const amount = Number(order.final_payable_amount);
    if (!isRazorpayConfigured()) {
      if (!isRazorpaySimulationEnabled()) {
        return serverError("Payment gateway is not configured on the server");
      }
      const amountPaise = Math.round(amount * 100);
      if (amountPaise < 100) {
        return badRequest("Invalid payment amount");
      }
      const simOrderId = `sim_order_${crypto.randomBytes(8).toString("hex")}`;
      const simAuthToken = createSimulatedOrderToken(
        order.order_number,
        simOrderId,
        ctx.customerId
      );

      await execute(
        `INSERT INTO payments (order_id, gateway_order_id, amount, currency, status, method, created_at, updated_at)
         VALUES (?, ?, ?, 'INR', 'CREATED', 'RAZORPAY_SIMULATED', NOW(), NOW())`,
        [order.id, simOrderId, amount]
      );

      return ok(
        {
          simulated: true,
          simAuthToken,
          orderNumber: order.order_number,
          gatewayOrderId: simOrderId,
          razorpayOrderId: simOrderId,
          amountPaise,
          amountInPaise: amountPaise,
          amount,
          currency: "INR",
          keyId: "rzp_sim_mode",
          customerName: (order.customer_name || "").trim(),
          customerEmail: order.customer_email || ctx.user.email || "",
          customerPhone: order.customer_phone || "",
        },
        "Simulated payment order created"
      );
    }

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
        simulated: false,
        orderNumber: order.order_number,
        gatewayOrderId: gwOrder.gatewayOrderId,
        razorpayOrderId: gwOrder.gatewayOrderId,
        amountPaise: gwOrder.amountPaise,
        amountInPaise: gwOrder.amountPaise,
        amount,
        currency: gwOrder.currency,
        keyId: gwOrder.keyId,
        customerName: (order.customer_name || "").trim(),
        customerEmail: order.customer_email || ctx.user.email || "",
        customerPhone: order.customer_phone || "",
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
