import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const ruleSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().max(400).optional().nullable(),
  minQuantity: z.coerce.number().int().min(1),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.coerce.number().min(0),
  minOrderValue: z.coerce.number().min(0).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).optional().nullable(),
  isStackable: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  priority: z.coerce.number().int().optional().default(0),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM quantity_discount_rules ORDER BY min_quantity ASC, priority DESC, id ASC"
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        description: r.description,
        minQuantity: Number(r.min_quantity),
        discountType: r.discount_type,
        discountValue: Number(r.discount_value),
        minOrderValue: Number(r.min_order_value || 0),
        maxDiscountAmount:
          r.max_discount_amount !== null ? Number(r.max_discount_amount) : null,
        isStackable: Boolean(r.is_stackable),
        isActive: Boolean(r.is_active),
        priority: Number(r.priority || 0),
      })),
      "Quantity discount rules fetched"
    );
  } catch (err) {
    console.error("Admin quantity discounts GET error:", err);
    return serverError("Failed to fetch quantity discount rules");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = ruleSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid quantity discount rule");

    const d = parsed.data;
    const res = await execute(
      `INSERT INTO quantity_discount_rules (
        name, description, min_quantity, discount_type, discount_value,
        min_order_value, max_discount_amount, is_stackable, is_active, priority, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        d.name.trim(),
        d.description || null,
        d.minQuantity,
        d.discountType,
        d.discountValue,
        d.minOrderValue,
        d.maxDiscountAmount ?? null,
        d.isStackable ? 1 : 0,
        d.isActive ? 1 : 0,
        d.priority,
      ]
    );

    return created({ id: res.insertId, ...d }, "Quantity discount rule created");
  } catch (err) {
    console.error("Admin quantity discounts POST error:", err);
    return serverError("Failed to create quantity discount rule");
  }
}
