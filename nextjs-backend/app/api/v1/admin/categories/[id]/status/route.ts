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
  if (!/^\d+$/.test(id)) return badRequest("Invalid category ID");

  try {
    const row = await queryOne<RowDataPacket & { is_active: number }>(
      "SELECT is_active FROM categories WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    if (!row) return notFound("Category not found");

    const next = row.is_active ? 0 : 1;
    await execute("UPDATE categories SET is_active = ?, updated_at = NOW() WHERE id = ?", [
      next,
      Number(id),
    ]);
    return ok({ id: Number(id), isActive: Boolean(next) }, "Category status updated");
  } catch (err) {
    console.error("Admin category status error:", err);
    return serverError("Failed to update category status");
  }
}
