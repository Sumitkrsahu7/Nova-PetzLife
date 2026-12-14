import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid return ID");

  const body = await request.json().catch(() => ({}));
  const approved = body?.approved !== false;
  const isResellable =
    typeof body?.isResellable === "boolean" ? (body.isResellable ? 1 : 0) : null;
  const nextStatus = approved ? "APPROVED" : "REJECTED";

  try {
    // Note: inventory is intentionally NOT auto-restocked on return inspection per store policy.
    const res = await execute(
      "UPDATE return_requests SET status = ?, is_resellable = COALESCE(?, is_resellable), updated_at = NOW() WHERE id = ?",
      [nextStatus, isResellable, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Return request not found");
    return ok({ id: Number(id), status: nextStatus }, `Return ${nextStatus.toLowerCase()}`);
  } catch (err) {
    console.error("Admin return inspect error:", err);
    return serverError("Failed to inspect return");
  }
}
