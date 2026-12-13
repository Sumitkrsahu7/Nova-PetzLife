import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface DailyOfferRow extends RowDataPacket {
  id: number;
  title: string;
  description: string | null;
  badge_text: string | null;
  coupon_code: string | null;
  discount_type: string;
  discount_value: string | number;
  min_purchase_amount: string | number | null;
  max_discount_amount: string | number | null;
  applicable_category_slugs: string | null;
  is_active: number;
  valid_from: Date | null;
  expires_at: Date | null;
}

export async function GET() {
  try {
    // Continuity logic: keep the active offer until replaced, disabled, or expired.
    const row = await queryOne<DailyOfferRow>(
      `SELECT *
       FROM daily_offers
       WHERE is_active = 1
         AND (valid_from IS NULL OR valid_from <= NOW())
         AND (expires_at IS NULL OR expires_at >= NOW())
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`
    );

    if (!row) {
      return ok(null, "No active daily offer");
    }

    return ok(
      {
        id: Number(row.id),
        title: row.title,
        description: row.description,
        badgeText: row.badge_text,
        couponCode: row.coupon_code,
        discountType: row.discount_type,
        discountValue: Number(row.discount_value),
        minPurchaseAmount:
          row.min_purchase_amount !== null
            ? Number(row.min_purchase_amount)
            : 0,
        maxDiscountAmount:
          row.max_discount_amount !== null
            ? Number(row.max_discount_amount)
            : null,
        applicableCategorySlugs: row.applicable_category_slugs
          ? row.applicable_category_slugs
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
        isActive: Boolean(row.is_active),
        validFrom: row.valid_from,
        expiresAt: row.expires_at,
      },
      "Active daily offer fetched"
    );
  } catch (err) {
    console.error("Daily offer error:", err);
    return serverError("Failed to fetch daily offer");
  }
}
