import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const couponSchema = z.object({
  code: z.string().min(2).max(50),
  description: z.string().max(255).optional().nullable(),
  discountType: z.enum(["PERCENTAGE", "FIXED", "FLAT"]),
  discountValue: z.coerce.number().min(0),
  minOrderValue: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  usageLimit: z.coerce.number().int().min(1).optional().nullable(),
  perCustomerUsageLimit: z.coerce.number().int().min(1).optional().default(1),
  firstOrderOnly: z.boolean().optional().default(false),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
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
      `SELECT cp.*, c.name AS category_name
       FROM coupons cp
       LEFT JOIN categories c ON c.id = cp.category_id
       ORDER BY cp.id DESC`
    );
    return ok(
      rows.map((c) => ({
        id: Number(c.id),
        code: c.code,
        description: c.description,
        discountType: c.discount_type === "FLAT" ? "FIXED" : c.discount_type,
        discountValue: Number(c.discount_value),
        minOrderValue: Number(c.min_order_value || 0),
        maxDiscountAmount:
          c.max_discount_amount !== null ? Number(c.max_discount_amount) : null,
        categoryId: c.category_id !== null && c.category_id !== undefined ? Number(c.category_id) : null,
        categoryName: (c.category_name as string) || null,
        usageLimit: c.usage_limit !== null ? Number(c.usage_limit) : null,
        usageCount: Number(c.usage_count || 0),
        perCustomerUsageLimit:
          c.per_customer_usage_limit !== null
            ? Number(c.per_customer_usage_limit)
            : null,
        firstOrderOnly: Boolean(c.first_order_only),
        startDate: c.start_date,
        endDate: c.end_date,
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
  const auth = await requireAdminPermission(request, [
    "MANAGE_PRICING",
    "MANAGE_PRODUCTS",
    "PRODUCT_EDIT",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = couponSchema.safeParse(body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      return badRequest(details || "Invalid coupon payload");
    }

    const d = parsed.data;
    const cleanCode = d.code.trim().toUpperCase();
    if (d.discountType === "PERCENTAGE" && d.discountValue > 100) {
      return badRequest("Percentage discount cannot exceed 100%");
    }

    const startDt = d.startDate && d.startDate.trim() ? new Date(d.startDate.trim()) : null;
    const endDt = d.endDate && d.endDate.trim() ? new Date(d.endDate.trim()) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    if (startDt && Number.isNaN(startDt.getTime())) {
      return badRequest("Invalid start date");
    }
    if (Number.isNaN(endDt.getTime())) {
      return badRequest("Invalid expiry date");
    }
    if (startDt && startDt.getTime() > endDt.getTime()) {
      return badRequest("Start date cannot be after expiry date");
    }

    const existingDup = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM coupons WHERE UPPER(code) = ? LIMIT 1",
      [cleanCode]
    );
    if (existingDup) {
      return fail(`Coupon code "${cleanCode}" already exists. Please use a different code.`, 409);
    }

    let categoryName: string | null = null;
    if (d.categoryId !== null && d.categoryId !== undefined) {
      const cat = await queryOne<RowDataPacket & { id: number; name: string }>(
        "SELECT id, name FROM categories WHERE id = ? LIMIT 1",
        [d.categoryId]
      );
      if (!cat) return badRequest("Selected category does not exist");
      categoryName = cat.name;
    }

    const res = await execute(
      `INSERT INTO coupons (
        code, description, discount_type, discount_value, min_order_value,
        max_discount_amount, category_id, usage_limit, usage_count, per_customer_usage_limit,
        first_order_only, start_date, end_date, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, COALESCE(?, NOW()), ?, ?, NOW())`,
      [
        cleanCode,
        d.description || null,
        d.discountType,
        d.discountValue,
        d.minOrderValue,
        d.maxDiscountAmount ?? null,
        d.categoryId ?? null,
        d.usageLimit ?? null,
        d.perCustomerUsageLimit,
        d.firstOrderOnly ? 1 : 0,
        startDt,
        endDt,
        d.isActive ? 1 : 0,
      ]
    );

    return created({ id: res.insertId, ...d, code: cleanCode, categoryName }, "Coupon created");
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "ER_DUP_ENTRY") {
      return fail("Coupon code already exists. Please use a different code.", 409);
    }
    console.error("Admin coupons POST error:", err);
    return serverError("Failed to create coupon");
  }
}
