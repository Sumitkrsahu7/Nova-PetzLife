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
  if (!/^\d+$/.test(id)) return badRequest("Invalid customer ID");

  try {
    const cust = await queryOne<
      RowDataPacket & { id: number; user_id: number | null; is_active: number | null }
    >(
      `SELECT c.id, c.user_id, u.is_active
       FROM customers c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.id = ? LIMIT 1`,
      [Number(id)]
    );

    if (!cust) return notFound("Customer not found");
    if (!cust.user_id) {
      return badRequest("Guest shopper profile does not have a user account");
    }

    const nextActive = cust.is_active ? 0 : 1;
    await execute("UPDATE users SET is_active = ?, updated_at = NOW() WHERE id = ?", [
      nextActive,
      cust.user_id,
    ]);

    if (nextActive === 0) {
      await execute("DELETE FROM session_activity WHERE user_id = ? AND portal = 'CUSTOMER'", [cust.user_id]).catch(() => {});
      await execute("DELETE FROM refresh_tokens WHERE user_id = ?", [cust.user_id]).catch(() => {});
    }

    return ok({ id: Number(id), isActive: Boolean(nextActive) }, "Customer status updated");
  } catch (err) {
    console.error("Admin customer status PATCH error:", err);
    return serverError("Failed to update customer status");
  }
}
