import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireSuperAdmin, revokeAllUserTokens } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid staff ID");
  const targetId = Number(id);

  if (targetId === auth.user.id) {
    return badRequest("Cannot deactivate your own Super Admin account");
  }

  try {
    const row = await queryOne<RowDataPacket & { is_active: number }>(
      "SELECT is_active FROM users WHERE id = ? LIMIT 1",
      [targetId]
    );
    if (!row) return notFound("Staff account not found");

    const nextActive = row.is_active ? 0 : 1;
    await execute("UPDATE users SET is_active = ?, updated_at = NOW() WHERE id = ?", [
      nextActive,
      targetId,
    ]);
    if (!nextActive) {
      await revokeAllUserTokens(targetId).catch(() => {});
    }
    return ok({ id: targetId, isActive: Boolean(nextActive) }, "Staff status toggled");
  } catch (err) {
    console.error("Admin staff toggle-status error:", err);
    return serverError("Failed to toggle staff status");
  }
}
