import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { pool } from "@/lib/db";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const inquirySchema = z.object({
  name: z.string().min(1, "Name is required").max(120),
  email: z.string().email("Valid email is required").max(150),
  phone: z.string().min(6, "Phone number is required").max(30),
  orderNumber: z.string().max(60).optional().nullable(),
  subject: z.string().min(2, "Subject is required").max(255),
  message: z.string().min(3, "Message is required").max(3000),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional().default("MEDIUM"),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "support-inquiry", 10, 60_000);
  if (!rl.allowed) {
    return fail("Too many support inquiries. Please wait before submitting again.", 429);
  }
  const conn = await pool.getConnection();
  try {
    const ctx = await resolveCartContext(request);
    const body = await request.json().catch(() => null);
    const parsed = inquirySchema.safeParse(body);
    if (!parsed.success) {
      const firstErr =
        parsed.error.issues[0]?.message || "Please complete all required inquiry fields";
      return badRequest(firstErr, parsed.error.flatten().fieldErrors);
    }

    const d = parsed.data;
    let customerId = ctx.customerId;
    let isGuest = false;

    if (customerId === null) {
      isGuest = true;
      const emailNorm = d.email.trim().toLowerCase();
      const [existingCust] = await conn.query<RowDataPacket[]>(
        `SELECT c.id
         FROM customers c
         JOIN users u ON u.id = c.user_id
         WHERE LOWER(u.email) = ?
         LIMIT 1`,
        [emailNorm]
      );

      if (existingCust.length > 0) {
        customerId = Number(existingCust[0].id);
      } else {
        const nameParts = d.name.trim().split(/\s+/);
        const firstName = nameParts[0] || "Guest";
        const lastName = nameParts.slice(1).join(" ") || "Customer";
        const randomHash = crypto.randomBytes(32).toString("hex");
        const [uRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
          [emailNorm, randomHash, firstName.slice(0, 80), lastName.slice(0, 80), d.phone.trim()]
        );
        const [cRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
          [uRes.insertId, emailNorm, d.phone.trim(), firstName.slice(0, 80), lastName.slice(0, 80)]
        );
        customerId = cRes.insertId;
      }
    }

    let orderId: number | null = null;
    const ordNum = d.orderNumber?.trim();
    if (ordNum) {
      const [ordRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
        [ordNum, customerId]
      );
      if (ordRows.length > 0) {
        orderId = Number(ordRows[0].id);
      }
    }

    const ticketNumber = `TKT-${Date.now()}-${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const guestAccessSecret = isGuest
      ? crypto.randomBytes(8).toString("hex").toUpperCase()
      : null;
    const guestAccessHash = guestAccessSecret
      ? crypto.createHash("sha256").update(guestAccessSecret).digest("hex")
      : null;

    await conn.beginTransaction();
    const [tRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO support_tickets
         (ticket_number, customer_id, order_id, subject, priority, status, guest_access_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, NOW(), NOW())`,
      [
        ticketNumber,
        customerId,
        orderId,
        d.subject.trim(),
        d.priority,
        guestAccessHash,
      ]
    );

    const senderLabel = `${d.name.trim()} (${d.phone.trim()})`;
    const [mRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'CUSTOMER', ?, ?, NOW())`,
      [tRes.insertId, senderLabel.slice(0, 100), d.message.trim()]
    );
    await conn.commit();

    const nowIso = new Date().toISOString();
    return created(
      {
        id: tRes.insertId,
        ticketNumber,
        guestAccessSecret: guestAccessSecret ?? undefined,
        customerId,
        customerName: d.name.trim(),
        customerEmail: d.email.trim(),
        customerPhone: d.phone.trim(),
        orderNumber: ordNum || undefined,
        subject: d.subject.trim(),
        priority: d.priority,
        status: "OPEN",
        messages: [
          {
            id: mRes.insertId,
            senderType: "CUSTOMER",
            senderId: senderLabel.slice(0, 100),
            message: d.message.trim(),
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      "Support inquiry submitted"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Support inquiry POST error:", err);
    return serverError("Failed to submit inquiry");
  } finally {
    conn.release();
  }
}
