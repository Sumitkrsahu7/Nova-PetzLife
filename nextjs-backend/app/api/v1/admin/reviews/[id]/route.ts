import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid review ID");

  try {
    const res = await execute("DELETE FROM reviews WHERE id = ?", [Number(id)]);
    if (res.affectedRows === 0) return notFound("Review not found");
    return ok(null, "Review deleted");
  } catch (err) {
    console.error("Admin review DELETE error:", err);
    return serverError("Failed to delete review");
  }
}
