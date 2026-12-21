import crypto from "crypto";
import { NextRequest } from "next/server";
import { fail, forbidden, notFound, ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ ticketNumber: string }> }
) {
  const rl = await checkRateLimitDistributed(request, "support-ticket-view", 30, 60_000);
  if (!rl.allowed) {
    return fail("Too many ticket lookup requests. Please wait.", 429);
  }
  try {
    const { ticketNumber } = await context.params;
    const ctx = await resolveCartContext(request);

    const ticket = await queryOne<RowDataPacket>(
      `SELECT t.*, u.first_name, u.last_name, u.email, u.phone,
              o.order_number, o.order_status, o.payment_status, o.final_payable_amount
       FROM support_tickets t
       JOIN customers c ON c.id = t.customer_id
       JOIN users u ON u.id = c.user_id
       LEFT JOIN orders o ON o.id = t.order_id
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
      return forbidden("Valid login or Guest Access Key is required to view this ticket");
    }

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
        customerEmail: ticket.email,
        customerPhone: ticket.phone,
        orderNumber: ticket.order_number || undefined,
        orderStatus: ticket.order_status || undefined,
        orderPaymentStatus: ticket.payment_status || undefined,
        orderFinalAmount:
          ticket.final_payable_amount !== null && ticket.final_payable_amount !== undefined
            ? Number(ticket.final_payable_amount)
            : undefined,
        subject: ticket.subject,
        priority: ticket.priority,
        status: ticket.status,
        assignedTo: ticket.assigned_to || undefined,
        messages: messages.map((m) => ({
          id: Number(m.id),
          senderType: m.sender_type,
          senderId: m.sender_id,
          message: m.message,
          attachmentUrl: m.attachment_url || undefined,
          createdAt: m.created_at,
        })),
        createdAt: ticket.created_at,
        updatedAt: ticket.updated_at,
      },
      "Support ticket fetched"
    );
  } catch (err) {
    console.error("Support ticket GET error:", err);
    return serverError("Failed to fetch support ticket");
  }
}
