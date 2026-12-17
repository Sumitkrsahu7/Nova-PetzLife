import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const offerSchema = z.object({
  badgeText: z.string().min(1).max(60),
  title: z.string().min(1).max(150),
  description: z.string().min(1).max(500),
  couponId: z.coerce.number().int().positive().optional().nullable(),
  couponCode: z.string().max(50).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_VIEW",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT d.*, cp.id AS linked_coupon_id, cp.code AS linked_coupon_code,
              cp.discount_type AS linked_discount_type, cp.discount_value AS linked_discount_value,
              cp.min_order_value AS linked_min_order_value, cp.max_discount_amount AS linked_max_discount_amount,
              cp.is_active AS linked_coupon_active, cp.end_date AS linked_coupon_end_date,
              c.name AS linked_category_name
       FROM daily_offers d
       LEFT JOIN coupons cp ON (cp.id = d.coupon_id OR (d.coupon_id IS NULL AND UPPER(cp.code) = UPPER(d.coupon_code)))
       LEFT JOIN categories c ON c.id = cp.category_id
       ORDER BY d.updated_at DESC, d.id DESC`
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        badgeText: r.badge_text,
        title: r.title,
        description: r.description,
        couponId: r.linked_coupon_id ? Number(r.linked_coupon_id) : (r.coupon_id ? Number(r.coupon_id) : null),
        couponCode: r.linked_coupon_code || r.coupon_code,
        discountType: r.linked_discount_type || r.discount_type,
        discountValue: Number(r.linked_discount_value ?? r.discount_value ?? 0),
        minPurchaseAmount: Number(r.linked_min_order_value ?? r.min_purchase_amount ?? 0),
        maxDiscountAmount:
          (r.linked_max_discount_amount ?? r.max_discount_amount) !== null
            ? Number(r.linked_max_discount_amount ?? r.max_discount_amount)
            : null,
        categoryName: r.linked_category_name || null,
        couponActive: r.linked_coupon_active !== null ? Boolean(r.linked_coupon_active) : false,
        isActive: Boolean(r.is_active),
        updatedAt: r.updated_at,
      })),
      "Daily offers fetched"
    );
  } catch (err) {
    console.error("Admin daily offers GET error:", err);
    return serverError("Failed to fetch daily offers");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "MANAGE_PRICING",
    "MANAGE_PRODUCTS",
    "PRODUCT_EDIT",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = offerSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Badge, label, description, and an active coupon are required");
    }

    const d = parsed.data;
    const coupon = d.couponId
      ? await queryOne<RowDataPacket>(
          `SELECT * FROM coupons
           WHERE id = ? AND is_active = 1
             AND (start_date IS NULL OR start_date <= NOW())
             AND (end_date IS NULL OR end_date >= NOW())
             AND (usage_limit IS NULL OR usage_count < usage_limit)
           LIMIT 1`,
          [d.couponId]
        )
      : d.couponCode
        ? await queryOne<RowDataPacket>(
            `SELECT * FROM coupons
             WHERE UPPER(code) = ? AND is_active = 1
               AND (start_date IS NULL OR start_date <= NOW())
               AND (end_date IS NULL OR end_date >= NOW())
               AND (usage_limit IS NULL OR usage_count < usage_limit)
             LIMIT 1`,
            [d.couponCode.trim().toUpperCase()]
          )
        : null;

    if (!coupon) {
      return badRequest("Please select a valid, active, non-expired coupon");
    }

    const res = await execute(
      `INSERT INTO daily_offers (
        title, description, badge_text, coupon_id, coupon_code, discount_type, discount_value,
        min_purchase_amount, max_discount_amount, applicable_category_slugs,
        is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NOW(), NOW())`,
      [
        d.title.trim(),
        d.description.trim(),
        d.badgeText.trim(),
        Number(coupon.id),
        String(coupon.code).toUpperCase(),
        String(coupon.discount_type),
        Number(coupon.discount_value),
        Number(coupon.min_order_value || 0),
        coupon.max_discount_amount !== null ? Number(coupon.max_discount_amount) : null,
        d.isActive ? 1 : 0,
      ]
    );

    return created(
      {
        id: res.insertId,
        badgeText: d.badgeText.trim(),
        title: d.title.trim(),
        description: d.description.trim(),
        couponId: Number(coupon.id),
        couponCode: String(coupon.code).toUpperCase(),
        discountType: String(coupon.discount_type),
        discountValue: Number(coupon.discount_value),
        minPurchaseAmount: Number(coupon.min_order_value || 0),
        maxDiscountAmount: coupon.max_discount_amount !== null ? Number(coupon.max_discount_amount) : null,
        isActive: d.isActive,
      },
      "Offer of the Day saved"
    );
  } catch (err) {
    console.error("Admin daily offer POST error:", err);
    return serverError("Failed to save Offer of the Day");
  }
}
