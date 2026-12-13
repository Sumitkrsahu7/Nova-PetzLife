import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const couponSchema = z.object({
  code: z.string().min(2).max(50),
  description: z.string().max(255).optional().nullable(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.coerce.number().min(0),
  minOrderValue: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
  usageLimit: z.coerce.number().int().min(1).optional().nullable(),
  perCustomerUsageLimit: z.coerce.number().int().min(1).optional().default(1),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM coupons ORDER BY id DESC"
    );
    return ok(
      rows.map((c) => ({
        id: Number(c.id),
        code: c.code,
        description: c.description,
        discountType: c.discount_type,
        discountValue: Number(c.discount_value),
        minOrderValue: Number(c.min_order_value || 0),
        maxDiscountAmount:
          c.max_discount_amount !== null ? Number(c.max_discount_amount) : null,
        usageLimit: c.usage_limit !== null ? Number(c.usage_limit) : null,
        usageCount: Number(c.usage_count || 0),
        perCustomerUsageLimit:
          c.per_customer_usage_limit !== null
            ? Number(c.per_customer_usage_limit)
            : null,
        isActive: Boolean(c.is_active),
      })),
      "Admin coupons fetched"
    );
  } catch (err) {
    console.error("Admin coupons GET error:", err);
    return serverError("Failed to fetch coupons");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = couponSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid coupon payload");

    const d = parsed.data;
    const res = await execute(
      `INSERT INTO coupons (
        code, description, discount_type, discount_value, min_order_value,
        max_discount_amount, usage_limit, usage_count, per_customer_usage_limit,
        is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NOW())`,
      [
        d.code.trim().toUpperCase(),
        d.description || null,
        d.discountType,
        d.discountValue,
        d.minOrderValue,
        d.maxDiscountAmount ?? null,
        d.usageLimit ?? null,
        d.perCustomerUsageLimit,
        d.isActive ? 1 : 0,
      ]
    );

    return created({ id: res.insertId, ...d }, "Coupon created");
  } catch (err) {
    console.error("Admin coupons POST error:", err);
    return serverError("Failed to create coupon");
  }
}
