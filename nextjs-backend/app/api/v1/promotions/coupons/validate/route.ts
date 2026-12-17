import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { queryOne } from "@/lib/db";
import { calculateCouponDiscount } from "@/lib/pricing";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const validateSchema = z.object({
  code: z.string().min(1).max(50),
  cartSubtotal: z.coerce.number().min(0),
});

interface CouponRow extends RowDataPacket {
  id: number;
  code: string;
  discount_type: string;
  discount_value: string | number;
  min_order_value: string | number | null;
  max_discount_amount: string | number | null;
  usage_limit: number | null;
  usage_count: number;
  per_customer_usage_limit: number | null;
  start_date: Date | null;
  end_date: Date | null;
  is_active: number;
}

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "coupon-validate", 20, 60_000);
  if (!rl.allowed) {
    return fail("Too many coupon validation requests. Please wait.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = validateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid coupon code and cartSubtotal are required");
    }

    const code = parsed.data.code.trim().toUpperCase();
    const { cartSubtotal } = parsed.data;
    const ctx = await resolveCartContext(request);

    const coupon = await queryOne<CouponRow>(
      "SELECT * FROM coupons WHERE UPPER(code) = ? LIMIT 1",
      [code]
    );

    if (!coupon) {
      const dailyOffer = await queryOne<
        RowDataPacket & {
          id: number;
          title: string;
          coupon_code: string;
          discount_type: string;
          discount_value: string | number;
          min_purchase_amount: string | number | null;
          expires_at: Date | null;
          is_active: number;
        }
      >(
        `SELECT id, title, coupon_code, discount_type, discount_value, min_purchase_amount, expires_at, is_active
         FROM daily_offers
         WHERE UPPER(coupon_code) = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY updated_at DESC, id DESC
         LIMIT 1`,
        [code]
      );

      if (dailyOffer) {
        const dResult = calculateCouponDiscount(
          {
            id: Number(dailyOffer.id),
            code: dailyOffer.coupon_code,
            discountType: dailyOffer.discount_type,
            discountValue: Number(dailyOffer.discount_value),
            minOrderValue:
              dailyOffer.min_purchase_amount !== null
                ? Number(dailyOffer.min_purchase_amount)
                : null,
            maxDiscountAmount: null,
            usageLimit: null,
            usageCount: 0,
            perCustomerUsageLimit: null,
            startDate: null,
            endDate: dailyOffer.expires_at,
            isActive: Boolean(dailyOffer.is_active),
          },
          cartSubtotal,
          0
        );
        return ok(dResult, "Coupon validation result");
      }

      return ok(
        {
          valid: false,
          code,
          discountAmount: 0,
          finalAmount: cartSubtotal,
          message: "Invalid coupon code",
        },
        "Coupon validation result"
      );
    }

    let customerUsageCount = 0;
    if (ctx.customerId !== null) {
      const usageRow = await queryOne<RowDataPacket & { cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = ? AND customer_id = ?",
        [coupon.id, ctx.customerId]
      );
      customerUsageCount = Number(usageRow?.cnt || 0);
    }

    const result = calculateCouponDiscount(
      {
        id: Number(coupon.id),
        code: coupon.code,
        discountType: coupon.discount_type,
        discountValue: Number(coupon.discount_value),
        minOrderValue:
          coupon.min_order_value !== null
            ? Number(coupon.min_order_value)
            : null,
        maxDiscountAmount:
          coupon.max_discount_amount !== null
            ? Number(coupon.max_discount_amount)
            : null,
        usageLimit:
          coupon.usage_limit !== null ? Number(coupon.usage_limit) : null,
        usageCount: Number(coupon.usage_count || 0),
        perCustomerUsageLimit:
          coupon.per_customer_usage_limit !== null
            ? Number(coupon.per_customer_usage_limit)
            : null,
        startDate: coupon.start_date,
        endDate: coupon.end_date,
        isActive: Boolean(coupon.is_active),
      },
      cartSubtotal,
      customerUsageCount
    );

    return ok(
      {
        valid: result.valid,
        code: coupon.code,
        discountAmount: result.discountAmount,
        finalAmount: Math.max(
          0,
          Math.round((cartSubtotal - result.discountAmount) * 100) / 100
        ),
        message: result.message,
      },
      "Coupon validation result"
    );
  } catch (err) {
    console.error("Validate coupon error:", err);
    return serverError("Failed to validate coupon");
  }
}
