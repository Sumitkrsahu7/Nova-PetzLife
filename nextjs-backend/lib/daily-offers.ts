import { query } from "./db";
import type { RowDataPacket } from "mysql2/promise";

export interface ActiveOfferRow extends RowDataPacket {
  id: number;
  title: string;
  description: string | null;
  badge_text: string | null;
  coupon_id: number;
  coupon_code: string;
  discount_type: string;
  discount_value: string | number;
  min_order_value: string | number | null;
  max_discount_amount: string | number | null;
  category_id: number | null;
  category_name: string | null;
  category_slug: string | null;
  first_order_only: number | null;
  end_date: Date | null;
  is_active: number;
}

export interface ActiveDailyOfferDto {
  id: number;
  badgeText: string;
  title: string;
  description: string;
  couponId: number;
  couponCode: string;
  discountType: string;
  discountValue: number;
  minPurchaseAmount: number;
  maxDiscountAmount: number | null;
  categoryId: number | null;
  categoryName: string | null;
  categorySlug: string | null;
  firstOrderOnly: boolean;
  expiresAt: Date | null;
  isActive: boolean;
}

export function mapActiveDailyOffer(row: ActiveOfferRow): ActiveDailyOfferDto {
  return {
    id: Number(row.id),
    badgeText: row.badge_text || "TODAY'S SPECIAL",
    title: row.title,
    description: row.description || "",
    couponId: Number(row.coupon_id),
    couponCode: String(row.coupon_code).toUpperCase(),
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    minPurchaseAmount:
      row.min_order_value !== null ? Number(row.min_order_value) : 0,
    maxDiscountAmount:
      row.max_discount_amount !== null ? Number(row.max_discount_amount) : null,
    categoryId:
      row.category_id !== null && row.category_id !== undefined
        ? Number(row.category_id)
        : null,
    categoryName: row.category_name || null,
    categorySlug: row.category_slug || null,
    firstOrderOnly: Boolean(row.first_order_only),
    expiresAt: row.end_date,
    isActive: Boolean(row.is_active),
  };
}

export async function getActiveDailyOffersList(limit?: number): Promise<ActiveDailyOfferDto[]> {
  const limitClause = typeof limit === "number" && limit > 0 ? `LIMIT ${Math.floor(limit)}` : "";
  const rows = await query<ActiveOfferRow[]>(
    `SELECT d.id, d.title, d.description, d.badge_text, d.is_active,
            cp.id AS coupon_id, cp.code AS coupon_code, cp.discount_type, cp.discount_value,
            cp.min_order_value, cp.max_discount_amount, cp.category_id, c.name AS category_name,
            c.slug AS category_slug, cp.first_order_only, cp.end_date
     FROM daily_offers d
     INNER JOIN coupons cp ON (cp.id = d.coupon_id OR (d.coupon_id IS NULL AND UPPER(cp.code) COLLATE utf8mb4_unicode_ci = UPPER(d.coupon_code) COLLATE utf8mb4_unicode_ci))
     LEFT JOIN categories c ON c.id = cp.category_id
     WHERE d.is_active = 1
       AND (d.valid_from IS NULL OR d.valid_from <= NOW())
       AND (d.expires_at IS NULL OR d.expires_at >= NOW())
       AND cp.is_active = 1
       AND (cp.start_date IS NULL OR cp.start_date <= NOW())
       AND (cp.end_date IS NULL OR cp.end_date >= NOW())
       AND (cp.usage_limit IS NULL OR cp.usage_count < cp.usage_limit)
     ORDER BY d.updated_at DESC, d.id DESC
     ${limitClause}`
  );
  return rows.map(mapActiveDailyOffer);
}
