import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface WelcomeOfferRow extends RowDataPacket {
  id: number;
  is_enabled: number;
  offer_mode: string;
  discount_percentage: string | number;
  coupon_code: string | null;
  min_purchase_amount: string | number | null;
  max_discount_amount: string | number | null;
  title: string | null;
  description: string | null;
  valid_from: Date | null;
  valid_until: Date | null;
}

export async function GET() {
  try {
    const row = await queryOne<WelcomeOfferRow>(
      "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    if (!row) {
      return ok(
        { isEnabled: false },
        "No welcome offer configured"
      );
    }

    const now = Date.now();
    const withinWindow =
      (!row.valid_from || new Date(row.valid_from).getTime() <= now) &&
      (!row.valid_until || new Date(row.valid_until).getTime() >= now);

    return ok(
      {
        id: Number(row.id),
        isEnabled: Boolean(row.is_enabled) && withinWindow,
        offerMode: row.offer_mode,
        discountPercentage: Number(row.discount_percentage || 0),
        couponCode: row.coupon_code,
        minPurchaseAmount:
          row.min_purchase_amount !== null
            ? Number(row.min_purchase_amount)
            : 0,
        maxDiscountAmount:
          row.max_discount_amount !== null
            ? Number(row.max_discount_amount)
            : null,
        title: row.title,
        description: row.description,
        validFrom: row.valid_from,
        validUntil: row.valid_until,
      },
      "Welcome offer config fetched"
    );
  } catch (err) {
    console.error("Welcome offer public error:", err);
    return serverError("Failed to fetch welcome offer config");
  }
}
