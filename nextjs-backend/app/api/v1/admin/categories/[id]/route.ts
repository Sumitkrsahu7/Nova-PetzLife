import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const catUpdateSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  displayOrder: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid category ID");

  const body = await request.json().catch(() => null);
  const parsed = catUpdateSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid category payload");

  const d = parsed.data;
  try {
    const res = await execute(
      `UPDATE categories
       SET name = ?, description = ?, image_url = ?, display_order = ?, is_active = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        d.name.trim(),
        d.description || null,
        d.imageUrl || null,
        d.displayOrder,
        d.isActive ? 1 : 0,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Category not found");
    return ok({ id: Number(id), ...d }, "Category updated");
  } catch (err) {
    console.error("Admin category PUT error:", err);
    return serverError("Failed to update category");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid category ID");
  const categoryId = Number(id);

  try {
    const existing = await queryOne<RowDataPacket & { id: number; name: string }>(
      "SELECT id, name FROM categories WHERE id = ? LIMIT 1",
      [categoryId]
    );
    if (!existing) return notFound("Category not found");

    const prodCountRow = await queryOne<RowDataPacket & { cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?",
      [categoryId]
    );
    const productCount = Number(prodCountRow?.cnt || 0);
    if (productCount > 0) {
      return badRequest(
        `Cannot delete category '${existing.name}' because ${productCount} product(s) are assigned to it. Reassign those products or deactivate this category instead.`
      );
    }

    await execute(
      "UPDATE categories SET parent_id = NULL, updated_at = NOW() WHERE parent_id = ?",
      [categoryId]
    );
    await execute("DELETE FROM categories WHERE id = ?", [categoryId]);

    return ok(null, "Category deleted successfully");
  } catch (err) {
    console.error("Admin category DELETE error:", err);
    return serverError("Failed to delete category");
  }
}
