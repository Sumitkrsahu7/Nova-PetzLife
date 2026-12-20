import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import { verifyRazorpayWebhookSignature } from "@/lib/razorpay";
import {
  getLatestWelcomeConfig,
  recordWelcomeRedemptionTx,
} from "@/lib/welcome-offer";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const sigHeader = request.headers.get("x-razorpay-signature");

  if (!verifyRazorpayWebhookSignature(rawBody, sigHeader)) {
    return NextResponse.json(
      { status: "error", message: "Invalid webhook signature" },
      { status: 401 }
    );
  }

  let event: {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          error_description?: string;
        };
      };
    };
  };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { status: "error", message: "Malformed JSON payload" },
      { status: 400 }
    );
  }

  const eventName = event.event;
  const paymentEntity = event.payload?.payment?.entity;
  const gwOrderId = paymentEntity?.order_id;
  const gwPaymentId = paymentEntity?.id;

  if (!gwOrderId) {
    return NextResponse.json({ status: "ok", message: "Ignored event" });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [pRows] = await conn.query<
      (RowDataPacket & { id: number; order_id: number; status: string })[]
    >(
      "SELECT id, order_id, status FROM payments WHERE gateway_order_id = ? LIMIT 1 FOR UPDATE",
      [gwOrderId]
    );

    if (pRows.length > 0) {
      const paymentRow = pRows[0];
      const currentPayStatus = String(paymentRow.status || "").toUpperCase();
      if (eventName === "payment.captured" && currentPayStatus !== "CAPTURED") {
        await conn.execute(
          "UPDATE payments SET gateway_payment_id = ?, status = 'CAPTURED', completed_at = NOW(), updated_at = NOW() WHERE id = ?",
          [gwPaymentId || null, paymentRow.id]
        );
        const [ordRows] = await conn.query<
          (RowDataPacket & {
            order_status: string;
            payment_status: string;
            customer_id: number;
            welcome_discount_amount: string | number | null;
            user_id: number;
            email: string;
            phone: string | null;
          })[]
        >(
          `SELECT o.order_status, o.payment_status, o.customer_id, o.welcome_discount_amount, c.user_id, u.email, u.phone
           FROM orders o
           JOIN customers c ON c.id = o.customer_id
           JOIN users u ON u.id = c.user_id
           WHERE o.id = ? LIMIT 1 FOR UPDATE`,
          [paymentRow.order_id]
        );

        if (ordRows.length > 0) {
          const ord = ordRows[0];
          const ordStatus = String(ord.order_status || "").toUpperCase();
          const ordPayStatus = String(ord.payment_status || "").toUpperCase();

          if (ordStatus === "CANCELLED") {
            // CRITICAL: Do NOT silently reactivate a cancelled order on a late webhook!
            // Record the captured payment accurately so Admin sees "Paid – Refund Required".
            if (ordPayStatus !== "PAID") {
              await conn.execute(
                "UPDATE orders SET payment_status = 'PAID', paid_at = NOW(), updated_at = NOW() WHERE id = ?",
                [paymentRow.order_id]
              );
            }
            await conn.execute(
              `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
               VALUES (?, 'CANCELLED', 'CANCELLED', 'razorpay_webhook', ?, NOW())`,
              [
                paymentRow.order_id,
                `Late Razorpay payment captured (${gwPaymentId || gwOrderId}) after cancellation; order remains CANCELLED — refund required.`,
              ]
            );
          } else {
            if (ordPayStatus !== "PAID") {
              // Only advance order_status from PENDING_PAYMENT -> CONFIRMED; never downgrade PACKED/OUT_FOR_DELIVERY/DELIVERED.
              const nextOrderStatus =
                ordStatus === "PENDING_PAYMENT" ? "CONFIRMED" : ordStatus;
              await conn.execute(
                "UPDATE orders SET payment_status = 'PAID', order_status = ?, paid_at = NOW(), updated_at = NOW() WHERE id = ?",
                [nextOrderStatus, paymentRow.order_id]
              );
              if (ordStatus !== nextOrderStatus) {
                await conn.execute(
                  `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
                   VALUES (?, ?, ?, 'razorpay_webhook', 'Payment captured via Razorpay webhook', NOW())`,
                  [paymentRow.order_id, ordStatus, nextOrderStatus]
                );
              }
            }
            if (Number(ord.welcome_discount_amount || 0) > 0) {
              const wCfg = await getLatestWelcomeConfig(conn);
              try {
                await recordWelcomeRedemptionTx(conn, {
                  customerId: Number(ord.customer_id),
                  userId: Number(ord.user_id),
                  email: String(ord.email),
                  phone: ord.phone || null,
                  orderId: Number(paymentRow.order_id),
                  couponCode: wCfg?.couponCode || "WELCOME",
                  discountApplied: Number(ord.welcome_discount_amount),
                });
              } catch (wErr) {
                if (
                  !(
                    wErr instanceof Error &&
                    wErr.message.startsWith("WELCOME_ALREADY_REDEEMED:")
                  )
                ) {
                  throw wErr;
                }
              }
            }
            await ensureInvoiceForOrder(conn, Number(paymentRow.order_id), "Customer");
          }
        }
      } else if (eventName === "payment.failed" && currentPayStatus !== "CAPTURED" && currentPayStatus !== "FAILED") {
        await conn.execute(
          "UPDATE payments SET gateway_payment_id = ?, status = 'FAILED', failure_reason = ?, updated_at = NOW() WHERE id = ?",
          [
            gwPaymentId || null,
            paymentEntity?.error_description || "Payment failed",
            paymentRow.id,
          ]
        );
      }
    }

    await conn.commit();
    return NextResponse.json({
      status: "ok",
      message: "Webhook event processed",
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Webhook processing error:", err);
    return NextResponse.json(
      { status: "error", message: "Webhook processing failed" },
      { status: 500 }
    );
  } finally {
    conn.release();
  }
}
