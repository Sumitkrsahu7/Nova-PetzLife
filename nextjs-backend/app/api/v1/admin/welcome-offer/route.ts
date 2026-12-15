import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const welcomeSchema = z.object({
  isEnabled: z.coerce.boolean(),
  discountPercentage: z.coerce.number().min(1, "Discount percentage must be between 1 and 100").max(100),
  couponCode: z.string().trim().min(2, "Welcome coupon code is required").max(50),
  title: z.string().max(150).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  validFrom: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
});

function toMysqlDateTime(val?: string | null): string | null {
  if (!val) return null;
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 19).replace("T", " ");
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    return ok(
      row
        ? {
            id: Number(row.id),
            isEnabled: Boolean(row.is_enabled),
            offerMode: "COUPON",
            discountPercentage: Number(row.discount_percentage || 10),
            couponCode: row.coupon_code || "WELCOME10",
            minPurchaseAmount: 0,
            maxDiscountAmount: null,
            title: row.title || "WELCOME TO OUR STORE!",
            description:
              row.description ||
              `Enjoy ${Number(row.discount_percentage || 10)}% OFF on your first order.`,
            validFrom: row.valid_from ? new Date(row.valid_from).toISOString() : null,
            validUntil: row.valid_until ? new Date(row.valid_until).toISOString() : null,
          }
        : {
            isEnabled: false,
            offerMode: "COUPON",
            discountPercentage: 10,
            couponCode: "WELCOME10",
            minPurchaseAmount: 0,
            maxDiscountAmount: null,
            title: "WELCOME TO OUR STORE!",
            description: "Enjoy 10% OFF on your first order.",
            validFrom: null,
            validUntil: null,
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
    const raw = await request.json().catch(() => null);
    const body =
      raw && typeof raw === "object" && "config" in raw && raw.config
        ? { ...raw.config, validFrom: raw.validFrom ?? raw.config.validFrom, validUntil: raw.validUntil ?? raw.config.validUntil }
        : raw;

    const parsed = welcomeSchema.safeParse(body);
    if (!parsed.success) {
      const firstErr =
        parsed.error.issues[0]?.message || "Invalid welcome offer payload";
      return badRequest(firstErr, parsed.error.flatten().fieldErrors);
    }

    const d = parsed.data;
    const normalizedCode = d.couponCode.trim().toUpperCase();
    const validFrom = toMysqlDateTime(d.validFrom);
    const validUntil = toMysqlDateTime(d.validUntil);
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    if (existing) {
      await execute(
        `UPDATE welcome_offer_config
         SET is_enabled = ?, offer_mode = 'COUPON', discount_percentage = ?, coupon_code = ?,
             min_purchase_amount = 0, max_discount_amount = 0, title = ?, description = ?,
             valid_from = ?, valid_until = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.isEnabled ? 1 : 0,
          d.discountPercentage,
          normalizedCode,
          d.title?.trim() || "WELCOME TO OUR STORE!",
          d.description?.trim() || `Enjoy ${d.discountPercentage}% OFF on your first order.`,
          validFrom,
          validUntil,
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO welcome_offer_config (
          is_enabled, offer_mode, discount_percentage, coupon_code,
          min_purchase_amount, max_discount_amount, title, description,
          valid_from, valid_until, updated_at
        ) VALUES (?, 'COUPON', ?, ?, 0, 0, ?, ?, ?, ?, NOW())`,
        [
          d.isEnabled ? 1 : 0,
          d.discountPercentage,
          normalizedCode,
          d.title?.trim() || "WELCOME TO OUR STORE!",
          d.description?.trim() || `Enjoy ${d.discountPercentage}% OFF on your first order.`,
          validFrom,
          validUntil,
        ]
      );
    }

    return ok(
      {
        ...d,
        couponCode: normalizedCode,
        offerMode: "COUPON",
        minPurchaseAmount: 0,
        maxDiscountAmount: null,
      },
      "Welcome offer config updated"
    );
  } catch (err) {
    console.error("Admin welcome offer PUT error:", err);
    return serverError("Failed to update welcome offer config");
  }
}
