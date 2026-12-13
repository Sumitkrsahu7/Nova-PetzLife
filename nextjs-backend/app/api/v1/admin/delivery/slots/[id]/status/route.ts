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
  if (!/^\d+$/.test(id)) return badRequest("Invalid slot ID");

  try {
    const row = await queryOne<RowDataPacket & { is_active: number }>(
      "SELECT is_active FROM delivery_slots WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    if (!row) return notFound("Delivery slot not found");

    const next = row.is_active ? 0 : 1;
    await execute("UPDATE delivery_slots SET is_active = ? WHERE id = ?", [
      next,
      Number(id),
    ]);
    return ok({ id: Number(id), isActive: Boolean(next) }, "Slot status updated");
  } catch (err) {
    console.error("Admin delivery slot status error:", err);
    return serverError("Failed to update slot status");
  }
}
