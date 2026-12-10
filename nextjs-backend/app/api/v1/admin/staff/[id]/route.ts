import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { execute, pool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const statusSchema = z.object({
  isActive: z.boolean(),
});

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

  const body = await request.json().catch(() => null);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) return badRequest("isActive boolean is required");

  try {
    const res = await execute(
      "UPDATE users SET is_active = ?, updated_at = NOW() WHERE id = ?",
      [parsed.data.isActive ? 1 : 0, targetId]
    );
    if (res.affectedRows === 0) return notFound("Staff account not found");
    return ok({ id: targetId, isActive: parsed.data.isActive }, "Staff status updated");
  } catch (err) {
    console.error("Admin staff PATCH error:", err);
    return serverError("Failed to update staff status");
  }
}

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
  if (!body || typeof body !== "object") return badRequest("Invalid staff payload");

  try {
    const firstName = String(body.firstName || "").trim();
    const lastName = String(body.lastName || "").trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    if (!firstName) return badRequest("First name is required");

    const res = await execute(
      "UPDATE users SET first_name = ?, last_name = ?, phone = ?, updated_at = NOW() WHERE id = ?",
      [firstName, lastName, phone, targetId]
    );
    if (res.affectedRows === 0) return notFound("Staff account not found");
    return ok({ id: targetId, firstName, lastName, phone }, "Staff profile updated");
  } catch (err) {
    console.error("Admin staff PUT error:", err);
    return serverError("Failed to update staff account");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid staff ID");
  const targetId = Number(id);

  if (targetId === auth.user.id) {
    return badRequest("Cannot delete your own Super Admin account");
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [roles] = await conn.query<(RowDataPacket & { name: string })[]>(
      `SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
      [targetId]
    );
    if (roles.some((r) => r.name === "ROLE_SUPER_ADMIN")) {
      await conn.rollback();
      return fail("Cannot delete a Super Admin account", 403);
    }

    await conn.execute("DELETE FROM refresh_tokens WHERE user_id = ?", [targetId]);
    await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [targetId]);
    const [del] = await conn.query(
      "DELETE FROM users WHERE id = ?",
      [targetId]
    ) as [{ affectedRows: number }, unknown];
    await conn.commit();

    if (del.affectedRows === 0) return notFound("Staff account not found");
    return ok(null, "Sub-admin account deleted");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin staff DELETE error:", err);
    return serverError("Failed to delete staff account");
  } finally {
    conn.release();
  }
}
