import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const updateOfferSchema = z.object({
  title: z.string().min(1).max(150),
  description: z.string().max(500).optional().nullable(),
  badgeText: z.string().max(60).optional().nullable(),
  couponCode: z.string().max(50).optional().nullable(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.coerce.number().min(0),
  minPurchaseAmount: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
  applicableCategorySlugs: z.string().optional().nullable(),
  isActive: z.boolean().optional().default(true),
  expiresAt: z.string().optional().nullable(),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid offer ID");

  const body = await request.json().catch(() => null);
  const parsed = updateOfferSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid daily offer payload");

  try {
    const d = parsed.data;
    const expiresVal = d.expiresAt
      ? new Date(d.expiresAt).toISOString().slice(0, 19).replace("T", " ")
      : null;

    const res = await execute(
      `UPDATE daily_offers
       SET title = ?, description = ?, badge_text = ?, coupon_code = ?,
           discount_type = ?, discount_value = ?, min_purchase_amount = ?,
           max_discount_amount = ?, applicable_category_slugs = ?,
           is_active = ?, expires_at = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        d.title.trim(),
        d.description || null,
        d.badgeText || null,
        d.couponCode ? d.couponCode.trim().toUpperCase() : null,
        d.discountType,
        d.discountValue,
        d.minPurchaseAmount,
        d.maxDiscountAmount ?? null,
        d.applicableCategorySlugs || null,
        d.isActive ? 1 : 0,
        expiresVal,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Daily offer not found");
    return ok({ id: Number(id), ...d }, "Daily offer updated");
  } catch (err) {
    console.error("Admin daily-offers PUT error:", err);
    return serverError("Failed to update daily offer");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid offer ID");

  try {
    const res = await execute("DELETE FROM daily_offers WHERE id = ?", [Number(id)]);
    if (res.affectedRows === 0) return notFound("Daily offer not found");
    return ok(null, "Daily offer deleted");
  } catch (err) {
    console.error("Admin daily-offers DELETE error:", err);
    return serverError("Failed to delete daily offer");
  }
}
