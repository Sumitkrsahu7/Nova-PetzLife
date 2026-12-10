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
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");

  try {
    const res = await execute(
      "UPDATE products SET is_archived = 0, is_active = 1, updated_at = NOW() WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Product not found");
    return ok({ id: Number(id), isArchived: false }, "Product restored");
  } catch (err) {
    console.error("Admin product restore error:", err);
    return serverError("Failed to restore product");
  }
}
