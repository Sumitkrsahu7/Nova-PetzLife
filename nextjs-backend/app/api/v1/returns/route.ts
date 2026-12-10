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
      "SELECT id, final_payable_amount FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
      [parsed.data.orderNumber.trim(), ctx.customerId]
    );
    if (orders.length === 0) return notFound("Order not found");
    const order = orders[0];

    const returnNumber = `RET-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomInt(1000, 9999)}`;
    await conn.beginTransaction();
    const [retRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO return_requests
         (return_number, order_id, customer_id, status, reason, refund_amount, created_at, updated_at)
       VALUES (?, ?, ?, 'REQUESTED', ?, ?, NOW(), NOW())`,
      [
        returnNumber,
        order.id,
        ctx.customerId,
        parsed.data.reason.trim(),
        Number(order.final_payable_amount || 0),
      ]
    );

    if (parsed.data.items && parsed.data.items.length > 0) {
      for (const it of parsed.data.items) {
        await conn.execute(
          `INSERT INTO return_request_items (return_request_id, order_item_id, quantity, created_at)
           VALUES (?, ?, ?, NOW())`,
          [retRes.insertId, it.orderItemId, it.quantity]
        );
      }
    }

    await conn.commit();
    return created(
      { id: retRes.insertId, returnNumber, status: "REQUESTED" },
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
