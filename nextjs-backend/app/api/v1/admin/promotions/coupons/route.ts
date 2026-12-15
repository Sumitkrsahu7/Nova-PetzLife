import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const couponSchema = z.object({
  code: z.string().min(2).max(50),
  description: z.string().max(255).optional().nullable(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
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
        discountType: c.discount_type,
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
    if (!parsed.success) return badRequest("Invalid coupon payload");

    const d = parsed.data;
    if (d.discountType === "PERCENTAGE" && d.discountValue > 100) {
      return badRequest("Percentage discount cannot exceed 100%");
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
        d.code.trim().toUpperCase(),
        d.description || null,
        d.discountType,
        d.discountValue,
        d.minOrderValue,
        d.maxDiscountAmount ?? null,
        d.categoryId ?? null,
        d.usageLimit ?? null,
        d.perCustomerUsageLimit,
        d.firstOrderOnly ? 1 : 0,
        d.startDate ? new Date(d.startDate) : null,
        d.endDate ? new Date(d.endDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        d.isActive ? 1 : 0,
      ]
    );

    return created({ id: res.insertId, ...d, categoryName }, "Coupon created");
  } catch (err) {
    console.error("Admin coupons POST error:", err);
    return serverError("Failed to create coupon");
  }
}
