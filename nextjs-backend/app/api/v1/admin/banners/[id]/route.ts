import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const updateBannerSchema = z.object({
  title: z.string().min(1).max(150),
  subtitle: z.string().max(150).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  imageUrl: z.string().min(1).max(500),
  mobileImageUrl: z.string().max(500).optional().nullable(),
  ctaText: z.string().max(80).optional().nullable(),
  ctaDestination: z.string().max(255).optional().nullable(),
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
  if (!/^\d+$/.test(id)) return badRequest("Invalid banner ID");

  const body = await request.json().catch(() => null);
  const parsed = updateBannerSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid banner payload");

  try {
    const d = parsed.data;
    const res = await execute(
      `UPDATE hero_banners
       SET title = ?, subtitle = ?, description = ?, image_url = ?, mobile_image_url = ?,
           cta_text = ?, cta_destination = ?, display_order = ?, is_active = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        d.title.trim(),
        d.subtitle || null,
        d.description || null,
        d.imageUrl.trim(),
        d.mobileImageUrl || null,
        d.ctaText || null,
        d.ctaDestination || null,
        d.displayOrder,
        d.isActive ? 1 : 0,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Banner not found");
    return ok({ id: Number(id), ...d }, "Banner updated");
  } catch (err) {
    console.error("Admin banners PUT error:", err);
    return serverError("Failed to update banner");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid banner ID");

  try {
    const res = await execute("DELETE FROM hero_banners WHERE id = ?", [
      Number(id),
    ]);
    if (res.affectedRows === 0) return notFound("Banner not found");
    return ok(null, "Banner deleted");
  } catch (err) {
    console.error("Admin banners DELETE error:", err);
    return serverError("Failed to delete banner");
  }
}
