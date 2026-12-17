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
import { pool } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import {
  isRazorpaySimulationEnabled,
  verifyRazorpayPaymentSignature,
  verifySimulatedOrderToken,
} from "@/lib/razorpay";
import {
  getLatestWelcomeConfig,
  recordWelcomeRedemptionTx,
} from "@/lib/welcome-offer";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const verifySchema = z.object({
  orderNumber: z.string().min(1).max(50),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
  simulated: z.boolean().optional(),
  outcome: z.enum(["SUCCESS", "FAILED"]).optional(),
  simAuthToken: z.string().optional(),
  failureReason: z.string().max(255).optional(),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "payment-verify", 20, 60_000);
  if (!rl.allowed) {
    return fail("Too many payment verification requests. Please wait.", 429);
  }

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
      simulated,
      outcome,
      simAuthToken,
      failureReason,
    } = parsed.data;

    const isSimRequest =
      Boolean(simulated) || razorpayOrderId.startsWith("sim_order_");

    if (isSimRequest) {
      if (!isRazorpaySimulationEnabled()) {
        return badRequest("Simulated payments are disabled when real Razorpay gateway is active");
      }
      if (
        !simAuthToken ||
        !verifySimulatedOrderToken(
          orderNumber,
          razorpayOrderId,
          ctx.customerId,
          simAuthToken
        )
      ) {
        return badRequest("Invalid simulation verification token");
      }
    } else {
      // Verify HMAC-SHA256 signature first for real Razorpay payments
      const validSig = verifyRazorpayPaymentSignature(
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature
      );
      if (!validSig) {
        return badRequest("Invalid payment signature");
      }
    }

    await conn.beginTransaction();
    const [oRows] = await conn.query<
      (RowDataPacket & {
        id: number;
        customer_id: number;
        order_status: string;
        payment_status: string;
        final_payable_amount: string | number;
        welcome_discount_amount: string | number | null;
      })[]
    >(
      "SELECT id, customer_id, order_status, payment_status, final_payable_amount, welcome_discount_amount FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
      [orderNumber, ctx.customerId]
    );

    if (oRows.length === 0) {
      await conn.rollback();
      return notFound("Order not found");
    }
    const order = oRows[0];

    if (String(order.order_status).toUpperCase() === "CANCELLED") {
      await conn.rollback();
      return badRequest("Cannot verify payment for a cancelled order");
    }

    // Lock and validate the matching payment row for this exact order & gateway_order_id
    const [pRows] = await conn.query<
      (RowDataPacket & {
        id: number;
        amount: string | number;
        currency: string;
        status: string;
        method: string;
      })[]
    >(
      `SELECT id, amount, currency, status, method
       FROM payments
       WHERE order_id = ? AND gateway_order_id = ?
       LIMIT 1 FOR UPDATE`,
      [order.id, razorpayOrderId]
    );

    if (pRows.length === 0) {
      await conn.rollback();
      return notFound("Matching payment record not found for this order");
    }
    const paymentRow = pRows[0];

    if (isSimRequest && String(paymentRow.method).toUpperCase() !== "RAZORPAY_SIMULATED") {
      await conn.rollback();
      return badRequest("Simulated verification cannot be used on a non-simulated payment record");
    }
    if (!isSimRequest && String(paymentRow.method).toUpperCase() === "RAZORPAY_SIMULATED") {
      await conn.rollback();
      return badRequest("Invalid payment method for gateway verification");
    }

    // Amount & currency integrity check
    const orderAmount = Number(order.final_payable_amount);
    const paymentAmount = Number(paymentRow.amount);
    if (
      !Number.isFinite(paymentAmount) ||
      Math.abs(paymentAmount - orderAmount) > 0.01 ||
      String(paymentRow.currency || "INR").toUpperCase() !== "INR"
    ) {
      await conn.rollback();
      return badRequest("Payment amount or currency mismatch");
    }

    // Idempotent replay handling if already captured/simulated-paid & paid
    if (
      String(order.payment_status).toUpperCase() === "PAID" &&
      ["CAPTURED", "SIMULATED_PAID"].includes(String(paymentRow.status).toUpperCase())
    ) {
      await conn.commit();
      return ok(
        {
          orderNumber,
          paymentStatus: "PAID",
          orderStatus: order.order_status,
          simulated: isSimRequest,
          success: true,
          gatewayPaymentId: razorpayPaymentId,
          gatewayOrderId: razorpayOrderId,
          amount: orderAmount,
        },
        "Payment already verified"
      );
    }

    if (String(paymentRow.status).toUpperCase() === "FAILED") {
      await conn.rollback();
      return badRequest("Cannot capture a failed payment record");
    }

    if (isSimRequest && outcome === "FAILED") {
      const reason = failureReason?.trim() || "Simulated payment declined";
      await conn.execute(
        `UPDATE payments
         SET gateway_payment_id = ?, status = 'FAILED', failure_reason = ?, updated_at = NOW()
         WHERE id = ? AND order_id = ? AND status IN ('CREATED', 'PENDING')`,
        [razorpayPaymentId, reason, paymentRow.id, order.id]
      );
      await conn.commit();
      return ok(
        {
          orderNumber,
          paymentStatus: "PENDING",
          orderStatus: order.order_status,
          simulated: true,
          success: false,
          failureReason: reason,
        },
        reason
      );
    }

    const nextPaymentStatus = isSimRequest ? "SIMULATED_PAID" : "CAPTURED";
    const storedSig = isSimRequest ? "SIMULATED" : razorpaySignature;
    const historyReason = isSimRequest
      ? "Simulated online payment completed (demo mode)"
      : "Payment verified via Razorpay";

    const [payRes] = await conn.execute<ResultSetHeader>(
      `UPDATE payments
       SET gateway_payment_id = ?, gateway_signature = ?, status = ?, completed_at = NOW(), updated_at = NOW()
       WHERE id = ? AND order_id = ? AND status IN ('CREATED', 'PENDING')`,
      [razorpayPaymentId, storedSig, nextPaymentStatus, paymentRow.id, order.id]
    );

    if (payRes.affectedRows !== 1) {
      await conn.rollback();
      return badRequest("Payment record could not be transitioned");
    }

    if (String(order.payment_status).toUpperCase() !== "PAID") {
      await conn.execute(
        `UPDATE orders
         SET payment_status = 'PAID', order_status = 'CONFIRMED', paid_at = NOW(), updated_at = NOW()
         WHERE id = ?`,
        [order.id]
      );
      await conn.execute(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
         VALUES (?, ?, 'CONFIRMED', ?, ?, NOW())`,
        [order.id, order.order_status, ctx.user.email, historyReason]
      );

      const welcomeAmt = Number(order.welcome_discount_amount || 0);
      if (welcomeAmt > 0) {
        const wCfg = await getLatestWelcomeConfig(conn);
        try {
          await recordWelcomeRedemptionTx(conn, {
            customerId: Number(order.customer_id),
            userId: ctx.user.id,
            email: ctx.user.email,
            phone: ctx.user.phone || null,
            orderId: Number(order.id),
            couponCode: wCfg?.couponCode || "WELCOME",
            discountApplied: welcomeAmt,
          });
        } catch (wErr) {
          if (
            wErr instanceof Error &&
            wErr.message.startsWith("WELCOME_ALREADY_REDEEMED:")
          ) {
            await conn.rollback();
            return badRequest(
              "Welcome offer has already been redeemed on another order"
            );
          }
          throw wErr;
        }
      }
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
        amount: orderAmount,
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
