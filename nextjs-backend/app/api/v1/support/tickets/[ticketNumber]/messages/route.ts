import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, forbidden, notFound, ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const replySchema = z.object({
  message: z.string().min(1).max(3000),
  senderType: z.string().max(20).optional().default("CUSTOMER"),
  senderId: z.string().max(100).optional().default("Customer"),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ticketNumber: string }> }
) {
  try {
    const { ticketNumber } = await context.params;
    const ctx = await resolveCartContext(request);
    const body = await request.json().catch(() => null);
    const parsed = replySchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Message is required");
    }

    const ticket = await queryOne<RowDataPacket>(
      `SELECT t.*, u.first_name, u.last_name, u.email, u.phone
       FROM support_tickets t
       JOIN customers c ON c.id = t.customer_id
       JOIN users u ON u.id = c.user_id
       WHERE UPPER(t.ticket_number) = UPPER(?)
       LIMIT 1`,
      [ticketNumber.trim()]
    );

    if (!ticket) return notFound("Support ticket not found");

    const isOwner =
      ctx.customerId !== null && Number(ticket.customer_id) === ctx.customerId;
    const guestToken = request.headers.get("x-guest-access-token")?.trim();
    const guestHash = guestToken
      ? crypto.createHash("sha256").update(guestToken).digest("hex")
      : null;
    const isGuestAuthorized =
      Boolean(guestHash) &&
      Boolean(ticket.guest_access_hash) &&
      guestHash === ticket.guest_access_hash;

    if (!isOwner && !isGuestAuthorized) {
      return forbidden("Valid login or Guest Access Key is required to reply");
    }

    await execute(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'CUSTOMER', ?, ?, NOW())`,
      [ticket.id, parsed.data.senderId.slice(0, 100), parsed.data.message.trim()]
    );

    await execute("UPDATE support_tickets SET updated_at = NOW() WHERE id = ?", [
      ticket.id,
    ]);

    const messages = await query<RowDataPacket[]>(
      `SELECT id, sender_type, sender_id, message, attachment_url, created_at
       FROM support_messages
       WHERE ticket_id = ?
       ORDER BY created_at ASC, id ASC`,
      [ticket.id]
    );

    return ok(
      {
        id: Number(ticket.id),
        ticketNumber: ticket.ticket_number,
        customerId: Number(ticket.customer_id),
        customerName: `${ticket.first_name || ""} ${ticket.last_name || ""}`.trim() || "Customer",
        subject: ticket.subject,
        priority: ticket.priority,
        status: ticket.status,
        messages: messages.map((m) => ({
          id: Number(m.id),
          senderType: m.sender_type,
          senderId: m.sender_id,
          message: m.message,
          attachmentUrl: m.attachment_url || undefined,
          createdAt: m.created_at,
        })),
        createdAt: ticket.created_at,
        updatedAt: new Date().toISOString(),
      },
      "Reply posted"
    );
  } catch (err) {
    console.error("Support ticket reply error:", err);
    return serverError("Failed to post reply");
  }
}
