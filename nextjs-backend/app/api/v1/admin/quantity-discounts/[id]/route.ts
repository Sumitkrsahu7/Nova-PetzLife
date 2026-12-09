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
  if (!/^\d+$/.test(id)) return badRequest("Invalid rule ID");

  try {
    const res = await execute(
      "DELETE FROM quantity_discount_rules WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Rule not found");
    return ok(null, "Quantity discount rule deleted");
  } catch (err) {
    console.error("Admin quantity discounts DELETE error:", err);
    return serverError("Failed to delete quantity discount rule");
  }
}
