import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const replySchema = z.object({
  message: z.string().min(1).max(3000),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid ticket ID");

  const body = await request.json().catch(() => null);
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) return badRequest("Reply message is required");

  try {
    const t = await queryOne<RowDataPacket>(
      "SELECT id FROM support_tickets WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    if (!t) return notFound("Support ticket not found");

    await execute(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, message, created_at)
       VALUES (?, 'ADMIN', ?, ?, NOW())`,
      [t.id, auth.user.email, parsed.data.message.trim()]
    );
    await execute(
      "UPDATE support_tickets SET status = IF(status = 'OPEN', 'IN_PROGRESS', status), updated_at = NOW() WHERE id = ?",
      [t.id]
    );
    return ok({ ticketId: Number(t.id), repliedBy: auth.user.email }, "Reply sent");
  } catch (err) {
    console.error("Admin support reply POST error:", err);
    return serverError("Failed to send reply");
  }
}
