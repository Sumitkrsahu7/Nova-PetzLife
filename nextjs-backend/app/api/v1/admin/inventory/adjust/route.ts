import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const adjustSchema = z.object({
  inventoryId: z.coerce.number().int().positive().optional(),
  productId: z.coerce.number().int().positive().optional(),
  adjustment: z.coerce.number().int().optional(),
  quantityAdjustment: z.coerce.number().int().optional(),
  newStock: z.coerce.number().int().min(0).optional(),
  minThreshold: z.coerce.number().int().min(0).optional(),
  reason: z.string().max(255).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = adjustSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid inventory adjustment payload");

  const d = parsed.data;
  try {
    const row = d.inventoryId
      ? await queryOne<RowDataPacket>(
          "SELECT id, available_stock, min_stock_threshold FROM inventory WHERE id = ? LIMIT 1",
          [d.inventoryId]
        )
      : d.productId
        ? await queryOne<RowDataPacket>(
            "SELECT id, available_stock, min_stock_threshold FROM inventory WHERE product_id = ? LIMIT 1",
            [d.productId]
          )
        : null;

    if (!row) return notFound("Inventory record not found");

    const delta = d.adjustment ?? d.quantityAdjustment ?? 0;
    const nextStock =
      d.newStock !== undefined
        ? d.newStock
        : Math.max(0, Number(row.available_stock) + delta);
    const nextThresh =
      d.minThreshold !== undefined
        ? d.minThreshold
        : Number(row.min_stock_threshold || 5);

    await execute(
      "UPDATE inventory SET available_stock = ?, current_stock = ?, min_stock_threshold = ?, updated_at = NOW() WHERE id = ?",
      [nextStock, nextStock, nextThresh, row.id]
    );

    return ok(
      { id: Number(row.id), availableStock: nextStock, minThreshold: nextThresh },
      "Inventory adjusted"
    );
  } catch (err) {
    console.error("Admin inventory adjust error:", err);
    return serverError("Failed to adjust inventory");
  }
}
