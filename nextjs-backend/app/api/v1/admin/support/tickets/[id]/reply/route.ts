import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute } from "@/lib/db";
import { loadAdminTicketDetail } from "@/lib/support-tickets";

const replySchema = z.object({
  message: z.string().min(1).max(3000),
  senderType: z.string().max(20).optional(),
  senderId: z.string().max(100).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, ["CUSTOMER_SUPPORT_VIEW", "CUSTOMER_SUPPORT_EDIT"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!id || !id.trim()) return badRequest("Invalid ticket ID or number");

  const body = await request.json().catch(() => null);
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) return badRequest("Reply message is required");

  try {
    const existing = await loadAdminTicketDetail(id);
    if (!existing) return notFound("Support ticket not found");

    const senderLabel = (parsed.data.senderId || auth.user.email || "Store Desk").slice(0, 100);
    await execute(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'STAFF', ?, ?, NOW())`,
      [existing.id, senderLabel, parsed.data.message.trim()]
    );
    await execute(
      "UPDATE support_tickets SET status = IF(status = 'OPEN', 'IN_PROGRESS', status), updated_at = NOW() WHERE id = ?",
      [existing.id]
    );

    const updated = await loadAdminTicketDetail(String(existing.id));
    return ok(updated, "Reply sent");
  } catch (err) {
    console.error("Admin support reply POST error:", err);
    return serverError("Failed to send reply");
  }
}
