import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import { verifyRazorpayPaymentSignature } from "@/lib/razorpay";
import type { RowDataPacket } from "mysql2/promise";

const verifySchema = z.object({
  orderNumber: z.string().min(1).max(50),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

export async function POST(request: NextRequest) {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid payment verification payload");
    }

    const {
      orderNumber,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    } = parsed.data;

    // Verify HMAC-SHA256 signature first
    const validSig = verifyRazorpayPaymentSignature(
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    );
    if (!validSig) {
      return badRequest("Invalid payment signature");
    }

    await conn.beginTransaction();
    const [oRows] = await conn.query<
      (RowDataPacket & {
        id: number;
        order_status: string;
        payment_status: string;
        final_payable_amount: string | number;
      })[]
    >(
      "SELECT id, order_status, payment_status, final_payable_amount FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
      [orderNumber, ctx.customerId]
    );

    if (oRows.length === 0) {
      await conn.rollback();
      return notFound("Order not found");
    }
    const order = oRows[0];

    await conn.execute(
      `UPDATE payments
       SET gateway_payment_id = ?, gateway_signature = ?, status = 'CAPTURED', completed_at = NOW(), updated_at = NOW()
       WHERE order_id = ? AND gateway_order_id = ?`,
      [razorpayPaymentId, razorpaySignature, order.id, razorpayOrderId]
    );

    if (order.payment_status !== "PAID") {
      await conn.execute(
        `UPDATE orders
         SET payment_status = 'PAID', order_status = 'CONFIRMED', paid_at = NOW(), updated_at = NOW()
         WHERE id = ?`,
        [order.id]
      );
      await conn.execute(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
         VALUES (?, ?, 'CONFIRMED', ?, 'Payment verified via Razorpay', NOW())`,
        [order.id, order.order_status, ctx.user.email]
      );
    }

    await ensureInvoiceForOrder(
      conn,
      Number(order.id),
      `${ctx.user.firstName} ${ctx.user.lastName}`.trim()
    );

    await conn.commit();

    return ok(
      {
        orderNumber,
        paymentStatus: "PAID",
        gatewayPaymentId: razorpayPaymentId,
        gatewayOrderId: razorpayOrderId,
        amount: Number(order.final_payable_amount),
      },
      "Payment verified successfully"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Verify payment error:", err);
    return serverError("Payment verification failed");
  } finally {
    conn.release();
  }
}
