import { NextRequest } from "next/server";
import { ok, serverError, unauthorized } from "@/lib/api-response";
import { revokeAllUserTokens } from "@/lib/auth";
import { resolveCartContext } from "@/lib/cart";
import { pool } from "@/lib/db";
import { clearAccessCookie, clearRefreshCookie } from "@/lib/session-activity";
import type { RowDataPacket } from "mysql2/promise";

export async function DELETE(request: NextRequest) {
  const ctx = await resolveCartContext(request);
  if (!ctx.user || ctx.customerId === null) {
    return unauthorized("Authentication required");
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Remove session tokens, session activity, carts, addresses, pets, consents, push subscriptions
    await conn.execute("DELETE FROM refresh_tokens WHERE user_id = ?", [
      ctx.user.id,
    ]);
    await conn.execute("DELETE FROM session_activity WHERE user_id = ?", [
      ctx.user.id,
    ]).catch(() => {});
    await conn.execute(
      "DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id = ?)",
      [ctx.customerId]
    );
    await conn.execute("DELETE FROM carts WHERE customer_id = ?", [
      ctx.customerId,
    ]);
    await conn.execute("DELETE FROM customer_addresses WHERE customer_id = ?", [
      ctx.customerId,
    ]);
    await conn.execute("DELETE FROM pet_profiles WHERE customer_id = ?", [
      ctx.customerId,
    ]);
    await conn.execute(
      "DELETE FROM customer_marketing_consents WHERE customer_id = ?",
      [ctx.customerId]
    );
    await conn
      .execute("DELETE FROM push_subscriptions WHERE customer_id = ?", [
        ctx.customerId,
      ])
      .catch((err: { code?: string }) => {
        if (err?.code !== "ER_NO_SUCH_TABLE") throw err;
      });

    const [orderRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
      "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ?",
      [ctx.customerId]
    );

    if (Number(orderRows[0]?.cnt || 0) > 0) {
      // Preserve financial/order history integrity while anonymizing PII & deactivating login
      const anonEmail = `deleted_${ctx.user.id}_${Date.now()}@deleted.local`;
      await conn.execute(
        "UPDATE users SET email = ?, first_name = 'Deleted', last_name = 'User', phone = NULL, is_active = 0, updated_at = NOW() WHERE id = ?",
        [anonEmail, ctx.user.id]
      );
      await conn.execute(
        "UPDATE customers SET email = ?, first_name = 'Deleted', last_name = 'User', phone = NULL, updated_at = NOW() WHERE id = ?",
        [anonEmail, ctx.customerId]
      );
    } else {
      await conn.execute("DELETE FROM customers WHERE id = ?", [
        ctx.customerId,
      ]);
      await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [
        ctx.user.id,
      ]);
      await conn.execute("DELETE FROM users WHERE id = ?", [ctx.user.id]);
    }

    await conn.commit();
    await revokeAllUserTokens(ctx.user.id).catch(() => {});
    const response = ok(null, "Account deleted successfully");
    clearAccessCookie(response, "CUSTOMER");
    clearRefreshCookie(response, "CUSTOMER");
    return response;
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Delete account error:", err);
    return serverError("Failed to delete account");
  } finally {
    conn.release();
  }
}
