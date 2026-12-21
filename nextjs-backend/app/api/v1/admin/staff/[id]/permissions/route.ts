import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireSuperAdmin, revokeAllUserTokens } from "@/lib/auth";
import { pool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const permsSchema = z.object({
  permissionNames: z.array(z.string().min(1)).optional(),
  permissions: z.array(z.string().min(1)).optional(),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid staff ID");
  const targetId = Number(id);

  const body = await request.json().catch(() => null);
  const parsed = permsSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid permissions payload");

  const names = parsed.data.permissionNames ?? parsed.data.permissions ?? [];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute("DELETE FROM user_permissions WHERE user_id = ?", [targetId]);
    if (names.length > 0) {
      const placeholders = names.map(() => "?").join(",");
      const [pRows] = await conn.query<(RowDataPacket & { id: number })[]>(
        `SELECT id FROM permissions WHERE name IN (${placeholders})`,
        names
      );
      for (const p of pRows) {
        await conn.execute(
          "INSERT INTO user_permissions (user_id, permission_id) VALUES (?, ?)",
          [targetId, p.id]
        );
      }
    }
    await conn.commit();
    await revokeAllUserTokens(targetId).catch(() => {});
    return ok({ id: targetId, permissions: names }, "Staff permissions updated");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin staff permissions PUT error:", err);
    return serverError("Failed to update staff permissions");
  } finally {
    conn.release();
  }
}
