import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import { verifyRazorpayWebhookSignature } from "@/lib/razorpay";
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
        await conn.execute(
          "UPDATE orders SET payment_status = 'PAID', order_status = 'CONFIRMED', paid_at = NOW(), updated_at = NOW() WHERE id = ? AND payment_status != 'PAID'",
          [paymentRow.order_id]
        );
        await ensureInvoiceForOrder(conn, Number(paymentRow.order_id), "Customer");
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
