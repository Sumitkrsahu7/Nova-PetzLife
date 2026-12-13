import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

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

  try {
    const res = await execute(
      "UPDATE categories SET is_active = 0, updated_at = NOW() WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Category not found");
    return ok(null, "Category deactivated");
  } catch (err) {
    console.error("Admin category DELETE error:", err);
    return serverError("Failed to deactivate category");
  }
}
