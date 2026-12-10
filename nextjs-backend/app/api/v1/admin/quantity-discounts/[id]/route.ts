import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const updateRuleSchema = z.object({
  ruleName: z.string().min(1).max(150),
  minQuantity: z.coerce.number().int().min(1),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.coerce.number().min(0),
  maxDiscountCap: z.coerce.number().min(0).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid rule ID");

  const body = await request.json().catch(() => null);
  const parsed = updateRuleSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid quantity discount rule payload");

  try {
    const d = parsed.data;
    const res = await execute(
      `UPDATE quantity_discount_rules
       SET rule_name = ?, min_quantity = ?, discount_type = ?, discount_value = ?,
           max_discount_cap = ?, is_active = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        d.ruleName.trim(),
        d.minQuantity,
        d.discountType,
        d.discountValue,
        d.maxDiscountCap ?? null,
        d.isActive ? 1 : 0,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Rule not found");
    return ok({ id: Number(id), ...d }, "Quantity discount rule updated");
  } catch (err) {
    console.error("Admin quantity discounts PUT error:", err);
    return serverError("Failed to update quantity discount rule");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid rule ID");

  try {
    const res = await execute(
      "DELETE FROM quantity_discount_rules WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Rule not found");
    return ok(null, "Quantity discount rule deleted");
  } catch (err) {
    console.error("Admin quantity discounts DELETE error:", err);
    return serverError("Failed to delete quantity discount rule");
  }
}
