import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { loadAdminTicketDetail } from "@/lib/support-tickets";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!id || !id.trim()) return badRequest("Invalid ticket ID or number");

  try {
    const ticket = await loadAdminTicketDetail(id);
    if (!ticket) return notFound("Support ticket not found");
    return ok(ticket, "Admin support ticket fetched");
  } catch (err) {
    console.error("Admin support ticket GET error:", err);
    return serverError("Failed to fetch support ticket");
  }
}
