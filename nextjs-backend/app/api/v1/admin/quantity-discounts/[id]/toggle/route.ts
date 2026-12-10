import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid rule ID");

  try {
    const row = await queryOne<RowDataPacket & { is_active: number }>(
      "SELECT is_active FROM quantity_discount_rules WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    if (!row) return notFound("Quantity discount rule not found");

    const nextActive = row.is_active ? 0 : 1;
    await execute(
      "UPDATE quantity_discount_rules SET is_active = ?, updated_at = NOW() WHERE id = ?",
      [nextActive, Number(id)]
    );
    return ok({ id: Number(id), isActive: Boolean(nextActive) }, "Quantity discount rule toggled");
  } catch (err) {
    console.error("Admin quantity discount toggle error:", err);
    return serverError("Failed to toggle quantity discount rule");
  }
}
