import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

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
    const row = await queryOne<RowDataPacket & { is_active: number }>(
      "SELECT is_active FROM coupons WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    if (!row) return notFound("Coupon not found");

    const nextActive = row.is_active ? 0 : 1;
    await execute(
      "UPDATE coupons SET is_active = ? WHERE id = ?",
      [nextActive, Number(id)]
    );
    return ok({ id: Number(id), isActive: Boolean(nextActive) }, "Coupon status toggled");
  } catch (err) {
    console.error("Admin coupons toggle error:", err);
    return serverError("Failed to toggle coupon");
  }
}
