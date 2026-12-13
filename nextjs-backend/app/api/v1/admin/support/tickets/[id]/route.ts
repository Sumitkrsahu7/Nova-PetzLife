import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid ticket ID");

  try {
    const t = await queryOne<RowDataPacket>(
      `SELECT t.*, u.first_name, u.last_name, u.email, u.phone, o.order_number
       FROM support_tickets t
       LEFT JOIN customers c ON c.id = t.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.id = ? LIMIT 1`,
      [Number(id)]
    );
    if (!t) return notFound("Support ticket not found");

    const messages = await query<RowDataPacket[]>(
      `SELECT id, sender_type, sender_id, message, attachment_url, created_at
       FROM support_messages
       WHERE ticket_id = ?
       ORDER BY created_at ASC, id ASC`,
      [t.id]
    );

    return ok(
      {
        id: Number(t.id),
        ticketNumber: t.ticket_number,
        customerId: Number(t.customer_id),
        customerName: `${t.first_name || ""} ${t.last_name || ""}`.trim() || "Customer",
        customerEmail: t.email,
        customerPhone: t.phone,
        orderNumber: t.order_number || undefined,
        subject: t.subject,
        priority: t.priority,
        status: t.status,
        assignedTo: t.assigned_to || undefined,
        messages: messages.map((m) => ({
          id: Number(m.id),
          senderType: m.sender_type,
          senderId: m.sender_id,
          message: m.message,
          attachmentUrl: m.attachment_url || undefined,
          createdAt: m.created_at,
        })),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      },
      "Admin support ticket fetched"
    );
  } catch (err) {
    console.error("Admin support ticket GET error:", err);
    return serverError("Failed to fetch support ticket");
  }
}
