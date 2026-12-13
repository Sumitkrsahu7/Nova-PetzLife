import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const statusSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid ticket ID");

  const body = await request.json().catch(() => null);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid ticket status");

  try {
    const res = await execute(
      "UPDATE support_tickets SET status = ?, updated_at = NOW() WHERE id = ?",
      [parsed.data.status, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Support ticket not found");
    return ok({ id: Number(id), status: parsed.data.status }, "Ticket status updated");
  } catch (err) {
    console.error("Admin support status PATCH error:", err);
    return serverError("Failed to update ticket status");
  }
}
