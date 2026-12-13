import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  notFound,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const returnSchema = z.object({
  orderNumber: z.string().min(1).max(80),
  reason: z.string().min(3).max(500),
  items: z
    .array(
      z.object({
        orderItemId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = returnSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Order number and return reason are required");
    }

    const [orders] = await conn.query<RowDataPacket[]>(
      "SELECT id, order_status, payment_status, final_payable_amount, created_at FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
      [parsed.data.orderNumber.trim(), ctx.customerId]
    );
    if (orders.length === 0) return notFound("Order not found");
    const order = orders[0];

    const orderStatus = String(order.order_status || "").toUpperCase();
    const payStatus = String(order.payment_status || "").toUpperCase();
    if (!["DELIVERED", "COMPLETED"].includes(orderStatus)) {
      return badRequest(`Refunds can only be requested after delivery (current status: ${orderStatus}).`);
    }
    if (payStatus === "FAILED") {
      return badRequest("Failed payments are not eligible for refund.");
    }

    const reqItems = parsed.data.items || [];
    if (reqItems.length === 0) {
      return badRequest("Please select at least one eligible product to request a refund.");
    }

    await conn.beginTransaction();

    let computedRefundAmount = 0;
    const nowMs = Date.now();
    const orderCreatedMs = order.created_at ? new Date(String(order.created_at)).getTime() : nowMs;

    for (const reqIt of reqItems) {
      const [oiRows] = await conn.query<RowDataPacket[]>(
        `SELECT oi.id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price, oi.return_policy_snapshot,
                rp.return_allowed, rp.return_window_days
         FROM order_items oi
         LEFT JOIN product_return_policies rp ON rp.product_id = oi.product_id
         WHERE oi.id = ? AND oi.order_id = ?
         LIMIT 1 FOR UPDATE`,
        [reqIt.orderItemId, order.id]
      );
      if (oiRows.length === 0) {
        await conn.rollback();
        return badRequest("Selected item does not belong to this order.");
      }
      const oi = oiRows[0];

      let returnAllowed = oi.return_allowed !== null && oi.return_allowed !== undefined ? Boolean(oi.return_allowed) : true;
      let returnWindowDays = oi.return_window_days !== null && oi.return_window_days !== undefined ? Number(oi.return_window_days) : 7;
      if (oi.return_policy_snapshot) {
        try {
          const snap = JSON.parse(String(oi.return_policy_snapshot));
          if (typeof snap.returnAllowed === "boolean") returnAllowed = snap.returnAllowed;
          if (typeof snap.returnWindowDays === "number") returnWindowDays = snap.returnWindowDays;
        } catch {}
      }

      if (!returnAllowed) {
        await conn.rollback();
        return badRequest(`${oi.product_name} is not eligible for refund under this product's policy.`);
      }

      if (nowMs > orderCreatedMs + returnWindowDays * 24 * 60 * 60 * 1000) {
        await conn.rollback();
        return badRequest(`Refund window of ${returnWindowDays} days has expired for ${oi.product_name}.`);
      }

      const [existingRetRows] = await conn.query<(RowDataPacket & { used_qty: number })[]>(
        `SELECT COALESCE(SUM(rri.quantity), 0) AS used_qty
         FROM return_request_items rri
         INNER JOIN return_requests rr ON rr.id = rri.return_request_id
         WHERE rri.order_item_id = ? AND rr.status NOT IN ('REJECTED', 'CANCELLED')`,
        [reqIt.orderItemId]
      );
      const alreadyRequested = Number(existingRetRows[0]?.used_qty || 0);
      const remainingQty = Math.max(0, Number(oi.quantity || 0) - alreadyRequested);
      if (reqIt.quantity > remainingQty) {
        await conn.rollback();
        return badRequest(
          remainingQty === 0
            ? `A refund request has already been submitted for ${oi.product_name}.`
            : `Only ${remainingQty} unit(s) of ${oi.product_name} remain eligible for refund.`
        );
      }

      computedRefundAmount += Number(oi.unit_price || 0) * reqIt.quantity;
    }

    const returnNumber = `RET-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomInt(1000, 9999)}`;
    const [retRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO return_requests
         (request_number, order_id, customer_id, status, reason, created_at, updated_at)
       VALUES (?, ?, ?, 'REQUESTED', ?, NOW(), NOW())`,
      [
        returnNumber,
        order.id,
        ctx.customerId,
        parsed.data.reason.trim(),
      ]
    );

    for (const it of reqItems) {
      await conn.execute(
        `INSERT INTO return_request_items (return_request_id, order_item_id, quantity, created_at)
         VALUES (?, ?, ?, NOW())`,
        [retRes.insertId, it.orderItemId, it.quantity]
      );
    }

    try {
      await conn.execute(
        `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
         VALUES ('RETURN_REQUEST', ?, 'RETURN_REQUESTED', ?, NULL, ?, '127.0.0.1', NOW())`,
        [
          retRes.insertId,
          ctx.user.email,
          JSON.stringify({ returnNumber, orderNumber: parsed.data.orderNumber.trim(), items: reqItems, amount: computedRefundAmount }),
        ]
      );
    } catch {}

    await conn.commit();
    return created(
      {
        id: retRes.insertId,
        returnNumber,
        status: "REQUESTED",
        refundAmount: Math.round(computedRefundAmount * 100) / 100,
      },
      "Return request submitted"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Create return error:", err);
    return serverError("Failed to submit return request");
  } finally {
    conn.release();
  }
}
