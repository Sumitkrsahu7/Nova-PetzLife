import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const statusSchema = z.object({
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");
  const productId = Number(id);

  const body = await request.json().catch(() => ({}));
  const parsed = statusSchema.safeParse(body ?? {});
  if (!parsed.success) return badRequest("Invalid status payload");

  try {
    let targetActive: boolean;
    if (typeof parsed.data.isActive === "boolean") {
      targetActive = parsed.data.isActive;
    } else {
      const existing = await queryOne<RowDataPacket & { is_active: number }>(
        "SELECT is_active FROM products WHERE id = ? LIMIT 1",
        [productId]
      );
      if (!existing) return notFound("Product not found");
      targetActive = !Boolean(existing.is_active);
    }

    const res = await execute(
      "UPDATE products SET is_active = ?, updated_at = NOW() WHERE id = ?",
      [targetActive ? 1 : 0, productId]
    );
    if (res.affectedRows === 0) return notFound("Product not found");
    return ok({ id: productId, isActive: targetActive }, "Product status updated");
  } catch (err) {
    console.error("Admin product status error:", err);
    return serverError("Failed to update product status");
  }
}
