import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const welcomeSchema = z.object({
  isEnabled: z.coerce.boolean(),
  offerMode: z.enum(["DIRECT_PERCENTAGE", "COUPON"]).default("DIRECT_PERCENTAGE"),
  discountPercentage: z.coerce.number().min(0).max(100),
  couponCode: z.string().max(50).optional().nullable(),
  minPurchaseAmount: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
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
            offerMode: row.offer_mode || "DIRECT_PERCENTAGE",
            discountPercentage: Number(row.discount_percentage || 0),
            couponCode: row.coupon_code || "",
            minPurchaseAmount: Number(row.min_purchase_amount || 0),
            maxDiscountAmount:
              row.max_discount_amount !== null
                ? Number(row.max_discount_amount)
                : null,
            title: row.title || "",
            description: row.description || "",
            validFrom: row.valid_from ? new Date(row.valid_from).toISOString() : null,
            validUntil: row.valid_until ? new Date(row.valid_until).toISOString() : null,
          }
        : {
            isEnabled: false,
            offerMode: "DIRECT_PERCENTAGE",
            discountPercentage: 10,
            couponCode: "WELCOME10",
            minPurchaseAmount: 499,
            maxDiscountAmount: 300,
            title: "Welcome to Nova PetzLife!",
            description: "Enjoy a welcome discount on your very first order.",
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
    const validFrom = toMysqlDateTime(d.validFrom);
    const validUntil = toMysqlDateTime(d.validUntil);
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    if (existing) {
      await execute(
        `UPDATE welcome_offer_config
         SET is_enabled = ?, offer_mode = ?, discount_percentage = ?, coupon_code = ?,
             min_purchase_amount = ?, max_discount_amount = ?, title = ?, description = ?,
             valid_from = ?, valid_until = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.isEnabled ? 1 : 0,
          d.offerMode,
          d.discountPercentage,
          d.couponCode ? d.couponCode.trim().toUpperCase() : null,
          d.minPurchaseAmount,
          d.maxDiscountAmount ?? 0,
          d.title || "Welcome to Nova PetzLife!",
          d.description || "Enjoy a welcome discount on your very first order.",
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
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          d.isEnabled ? 1 : 0,
          d.offerMode,
          d.discountPercentage,
          d.couponCode ? d.couponCode.trim().toUpperCase() : null,
          d.minPurchaseAmount,
          d.maxDiscountAmount ?? 0,
          d.title || "Welcome to Nova PetzLife!",
          d.description || "Enjoy a welcome discount on your very first order.",
          validFrom,
          validUntil,
        ]
      );
    }

    return ok(d, "Welcome offer config updated");
  } catch (err) {
    console.error("Admin welcome offer PUT error:", err);
    return serverError("Failed to update welcome offer config");
  }
}
