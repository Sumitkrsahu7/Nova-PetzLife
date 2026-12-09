import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { queryOne } from "@/lib/db";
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
    const row = await queryOne<RowDataPacket & Record<string, unknown>>(
      `SELECT o.order_number, o.payment_status, o.final_payable_amount,
              p.gateway_order_id, p.gateway_payment_id, p.status AS gateway_status, p.method
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.order_number = ? AND o.customer_id = ?
       ORDER BY p.id DESC
       LIMIT 1`,
      [orderNumber, ctx.customerId]
    );

    if (!row) {
      return notFound("Order not found");
    }

    return ok(
      {
        orderNumber: row.order_number,
        paymentStatus: row.payment_status,
        gatewayStatus: row.gateway_status,
        gatewayOrderId: row.gateway_order_id,
        gatewayPaymentId: row.gateway_payment_id,
        method: row.method,
        amount: Number(row.final_payable_amount),
      },
      "Payment status fetched"
    );
  } catch (err) {
    console.error("Get payment status error:", err);
    return serverError("Failed to fetch payment status");
  }
}
