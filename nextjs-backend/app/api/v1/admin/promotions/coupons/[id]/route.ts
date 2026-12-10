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
  if (!/^\d+$/.test(id)) return badRequest("Invalid coupon ID");

  try {
    const res = await execute("DELETE FROM coupons WHERE id = ?", [Number(id)]);
    if (res.affectedRows === 0) return notFound("Coupon not found");
    return ok(null, "Coupon deleted");
  } catch (err) {
    console.error("Admin coupons DELETE error:", err);
    return serverError("Failed to delete coupon");
  }
}
