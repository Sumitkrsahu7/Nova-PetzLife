import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updateCouponSchema = z.object({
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

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "MANAGE_PRICING",
    "MANAGE_PRODUCTS",
    "PRODUCT_EDIT",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid coupon ID");

  try {
    const body = await request.json().catch(() => null);
    const parsed = updateCouponSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid coupon payload");

    const d = parsed.data;
    if (d.discountType === "PERCENTAGE" && d.discountValue > 100) {
      return badRequest("Percentage discount cannot exceed 100%");
    }
    if (d.categoryId !== null && d.categoryId !== undefined) {
      const cat = await queryOne<RowDataPacket & { id: number }>(
        "SELECT id FROM categories WHERE id = ? LIMIT 1",
        [d.categoryId]
      );
      if (!cat) return badRequest("Selected category does not exist");
    }

    const res = await execute(
      `UPDATE coupons
       SET code = ?, description = ?, discount_type = ?, discount_value = ?,
           min_order_value = ?, max_discount_amount = ?, category_id = ?,
           usage_limit = ?, per_customer_usage_limit = ?, first_order_only = ?,
           start_date = ?, end_date = ?, is_active = ?
       WHERE id = ?`,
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
        d.startDate ? new Date(d.startDate) : new Date(),
        d.endDate ? new Date(d.endDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        d.isActive ? 1 : 0,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Coupon not found");
    return ok({ id: Number(id), ...d }, "Coupon updated");
  } catch (err) {
    console.error("Admin coupons PUT error:", err);
    return serverError("Failed to update coupon");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "MANAGE_PRICING",
    "MANAGE_PRODUCTS",
    "PRODUCT_EDIT",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid coupon ID");

  try {
    const res = await execute("DELETE FROM coupons WHERE id = ?", [Number(id)]);
    if (res.affectedRows === 0) return notFound("Coupon not found");
    return ok(null, "Coupon deleted");
  } catch (err) {
    console.error("Admin coupons DELETE error:", err);
    return serverError("Failed to delete coupon");
  }
}
