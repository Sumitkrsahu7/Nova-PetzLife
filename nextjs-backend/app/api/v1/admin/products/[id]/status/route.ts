import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const statusSchema = z.object({
  isActive: z.boolean(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");

  const body = await request.json().catch(() => null);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) return badRequest("isActive boolean is required");

  try {
    const res = await execute(
      "UPDATE products SET is_active = ?, updated_at = NOW() WHERE id = ?",
      [parsed.data.isActive ? 1 : 0, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Product not found");
    return ok({ id: Number(id), isActive: parsed.data.isActive }, "Product status updated");
  } catch (err) {
    console.error("Admin product status error:", err);
    return serverError("Failed to update product status");
  }
}
