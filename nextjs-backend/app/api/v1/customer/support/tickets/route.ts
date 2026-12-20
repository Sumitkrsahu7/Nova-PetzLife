import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool, query } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const ticketSchema = z.object({
  subject: z.string().min(3).max(255),
  message: z.string().min(5).max(3000),
  orderId: z.coerce.number().int().positive().optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional().default("MEDIUM"),
});

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const rows = await query<RowDataPacket[]>(
      `SELECT t.id, t.ticket_number, t.order_id, o.order_number, t.subject, t.priority, t.status,
              t.created_at, t.updated_at,
              (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS message_count,
              (SELECT m.message FROM support_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS latest_message,
              (SELECT m.sender_type FROM support_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS latest_sender_type
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.customer_id = ?
       ORDER BY t.updated_at DESC, t.id DESC`,
      [ctx.customerId]
    );

    return ok(
      rows.map((t) => ({
        id: Number(t.id),
        ticketNumber: t.ticket_number,
        orderId: t.order_id !== null ? Number(t.order_id) : null,
        orderNumber: t.order_number || undefined,
        subject: t.subject,
        priority: t.priority,
        status: t.status,
        messageCount: Number(t.message_count || 0),
        latestMessage: t.latest_message || "",
        latestSenderType: t.latest_sender_type || undefined,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
      "Support tickets fetched"
    );
  } catch (err) {
    console.error("Get tickets error:", err);
    return serverError("Failed to fetch support tickets");
  }
}

export async function POST(request: NextRequest) {
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = ticketSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Subject and message are required");
    }

    if (parsed.data.orderId) {
      const [ownOrder] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM orders WHERE id = ? AND customer_id = ? LIMIT 1",
        [parsed.data.orderId, ctx.customerId]
      );
      if (ownOrder.length === 0) {
        return badRequest("Order not found for your account");
      }
    }

    const ticketNumber = `TKT-${Date.now()}-${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;

    await conn.beginTransaction();
    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO support_tickets (ticket_number, customer_id, order_id, subject, priority, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', NOW(), NOW())`,
      [
        ticketNumber,
        ctx.customerId,
        parsed.data.orderId ?? null,
        parsed.data.subject.trim(),
        parsed.data.priority,
      ]
    );

    await conn.execute(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'CUSTOMER', ?, ?, NOW())`,
      [res.insertId, String(ctx.customerId), parsed.data.message.trim()]
    );

    await conn.commit();

    return created(
      {
        id: res.insertId,
        ticketNumber,
        subject: parsed.data.subject.trim(),
        priority: parsed.data.priority,
        status: "OPEN",
      },
      "Support ticket created"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Create ticket error:", err);
    return serverError("Failed to create support ticket");
  } finally {
    conn.release();
  }
}
