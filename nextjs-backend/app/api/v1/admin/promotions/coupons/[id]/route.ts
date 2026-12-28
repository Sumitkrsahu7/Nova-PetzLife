import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updateCouponSchema = z.object({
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
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      return badRequest(details || "Invalid coupon payload");
    }

    const d = parsed.data;
    const cleanCode = d.code.trim().toUpperCase();
    if (d.discountType === "PERCENTAGE" && d.discountValue > 100) {
      return badRequest("Percentage discount cannot exceed 100%");
    }
    const startDt = d.startDate && d.startDate.trim() ? new Date(d.startDate.trim()) : new Date();
    const endDt = d.endDate && d.endDate.trim() ? new Date(d.endDate.trim()) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
      return badRequest("Invalid start or expiry date");
    }
    if (startDt.getTime() > endDt.getTime()) {
      return badRequest("Start date cannot be after expiry date");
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
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Coupon not found");
    return ok({ id: Number(id), ...d, code: cleanCode }, "Coupon updated");
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "ER_DUP_ENTRY") {
      return fail("Coupon code already exists. Please use a different code.", 409);
    }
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
