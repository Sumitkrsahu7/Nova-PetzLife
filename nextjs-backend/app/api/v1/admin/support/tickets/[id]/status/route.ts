import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";
import { ALLOWED_TICKET_STATUSES, loadAdminTicketDetail } from "@/lib/support-tickets";

const statusEnum = z.enum(ALLOWED_TICKET_STATUSES);

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!id || !id.trim()) return badRequest("Invalid ticket ID or number");

  const body = await request.json().catch(() => null);
  const rawStatus =
    body?.status ||
    request.nextUrl.searchParams.get("status") ||
    "";
  const parsedStatus = statusEnum.safeParse(String(rawStatus).trim().toUpperCase());
  if (!parsedStatus.success) return badRequest("Invalid ticket status");

  const assignedTo =
    typeof body?.assignedTo === "string"
      ? body.assignedTo.trim().slice(0, 120)
      : request.nextUrl.searchParams.get("assignedTo")?.trim().slice(0, 120) || null;

  try {
    const existing = await loadAdminTicketDetail(id);
    if (!existing) return notFound("Support ticket not found");

    if (assignedTo !== null) {
      await execute(
        "UPDATE support_tickets SET status = ?, assigned_to = ?, updated_at = NOW() WHERE id = ?",
        [parsedStatus.data, assignedTo || null, existing.id]
      );
    } else {
      await execute(
        "UPDATE support_tickets SET status = ?, updated_at = NOW() WHERE id = ?",
        [parsedStatus.data, existing.id]
      );
    }

    const updated = await loadAdminTicketDetail(String(existing.id));
    return ok(updated, "Ticket status updated");
  } catch (err) {
    console.error("Admin support status PATCH error:", err);
    return serverError("Failed to update ticket status");
  }
}
