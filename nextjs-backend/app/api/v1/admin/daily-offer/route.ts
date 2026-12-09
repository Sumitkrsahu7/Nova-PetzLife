import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const offerSchema = z.object({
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

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM daily_offers ORDER BY updated_at DESC, id DESC"
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        title: r.title,
        description: r.description,
        badgeText: r.badge_text,
        couponCode: r.coupon_code,
        discountType: r.discount_type,
        discountValue: Number(r.discount_value),
        minPurchaseAmount: Number(r.min_purchase_amount || 0),
        maxDiscountAmount:
          r.max_discount_amount !== null ? Number(r.max_discount_amount) : null,
        applicableCategorySlugs: r.applicable_category_slugs,
        isActive: Boolean(r.is_active),
        expiresAt: r.expires_at,
      })),
      "Daily offers fetched"
    );
  } catch (err) {
    console.error("Admin daily offers GET error:", err);
    return serverError("Failed to fetch daily offers");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = offerSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid daily offer payload");

    const d = parsed.data;
    const res = await execute(
      `INSERT INTO daily_offers (
        title, description, badge_text, coupon_code, discount_type, discount_value,
        min_purchase_amount, max_discount_amount, applicable_category_slugs,
        is_active, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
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
        d.expiresAt || null,
      ]
    );

    return created({ id: res.insertId, ...d }, "Daily offer created");
  } catch (err) {
    console.error("Admin daily offer POST error:", err);
    return serverError("Failed to create daily offer");
  }
}
