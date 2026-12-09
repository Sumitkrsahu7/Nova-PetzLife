import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const welcomeSchema = z.object({
  isEnabled: z.boolean(),
  offerMode: z.enum(["DIRECT_PERCENTAGE", "COUPON"]),
  discountPercentage: z.coerce.number().min(0).max(100),
  couponCode: z.string().max(50).optional().nullable(),
  minPurchaseAmount: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
  title: z.string().max(150).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const [row, stats] = await Promise.all([
      queryOne<RowDataPacket>(
        "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
      ),
      queryOne<RowDataPacket & { cnt: number; total_discount: string | number }>(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(discount_applied), 0) AS total_discount FROM welcome_offer_redemptions"
      ),
    ]);

    return ok(
      {
        config: row
          ? {
              id: Number(row.id),
              isEnabled: Boolean(row.is_enabled),
              offerMode: row.offer_mode,
              discountPercentage: Number(row.discount_percentage || 0),
              couponCode: row.coupon_code,
              minPurchaseAmount: Number(row.min_purchase_amount || 0),
              maxDiscountAmount:
                row.max_discount_amount !== null
                  ? Number(row.max_discount_amount)
                  : null,
              title: row.title,
              description: row.description,
            }
          : null,
        stats: {
          redemptionCount: Number(stats?.cnt || 0),
          totalDiscountGiven: Number(stats?.total_discount || 0),
        },
      },
      "Welcome offer admin config fetched"
    );
  } catch (err) {
    console.error("Admin welcome offer GET error:", err);
    return serverError("Failed to fetch welcome offer config");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = welcomeSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid welcome offer payload");

    const d = parsed.data;
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    if (existing) {
      await execute(
        `UPDATE welcome_offer_config
         SET is_enabled = ?, offer_mode = ?, discount_percentage = ?, coupon_code = ?,
             min_purchase_amount = ?, max_discount_amount = ?, title = ?, description = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.isEnabled ? 1 : 0,
          d.offerMode,
          d.discountPercentage,
          d.couponCode ? d.couponCode.trim().toUpperCase() : null,
          d.minPurchaseAmount,
          d.maxDiscountAmount ?? null,
          d.title || null,
          d.description || null,
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO welcome_offer_config (
          is_enabled, offer_mode, discount_percentage, coupon_code,
          min_purchase_amount, max_discount_amount, title, description, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          d.isEnabled ? 1 : 0,
          d.offerMode,
          d.discountPercentage,
          d.couponCode ? d.couponCode.trim().toUpperCase() : null,
          d.minPurchaseAmount,
          d.maxDiscountAmount ?? null,
          d.title || null,
          d.description || null,
        ]
      );
    }

    return ok(d, "Welcome offer config updated");
  } catch (err) {
    console.error("Admin welcome offer PUT error:", err);
    return serverError("Failed to update welcome offer config");
  }
}
