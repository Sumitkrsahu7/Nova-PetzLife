import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, forbidden, notFound, ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, query, queryOne } from "@/lib/db";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

function timingSafeHexEquals(a: string | null, b: string | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

const replySchema = z.object({
  message: z.string().min(1).max(3000),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ticketNumber: string }> }
) {
  const rl = await checkRateLimitDistributed(request, "support-ticket-reply", 20, 60_000);
  if (!rl.allowed) {
    return fail("Too many support replies. Please wait before posting again.", 429);
  }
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
    const isGuestAuthorized = timingSafeHexEquals(
      guestHash,
      ticket.guest_access_hash ? String(ticket.guest_access_hash) : null
    );

    if (!isOwner && !isGuestAuthorized) {
      return forbidden("Valid login or Guest Access Key is required to reply");
    }

    const derivedSenderId = isOwner && ctx.user
      ? (`${ctx.user.firstName} ${ctx.user.lastName}`.trim() || ctx.user.email).slice(0, 100)
      : "Guest";

    await execute(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'CUSTOMER', ?, ?, NOW())`,
      [ticket.id, derivedSenderId, parsed.data.message.trim()]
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
