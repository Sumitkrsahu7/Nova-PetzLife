import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  fail,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const emailSchema = z.object({
  email: z.string().email("Valid email address is required").max(150),
});

export async function PUT(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = emailSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message || "Valid email is required");
    }

    const nextEmail = parsed.data.email.trim().toLowerCase();
    const conflict = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1",
      [nextEmail, ctx.user.id]
    );
    if (conflict) {
      return fail("This email address is already registered to another account", 409);
    }

    await execute("UPDATE users SET email = ?, updated_at = NOW() WHERE id = ?", [
      nextEmail,
      ctx.user.id,
    ]);
    await execute("UPDATE customers SET email = ?, updated_at = NOW() WHERE id = ?", [
      nextEmail,
      ctx.customerId,
    ]);

    return ok({ email: nextEmail }, "Email address updated");
  } catch (err) {
    console.error("Update customer email error:", err);
    return serverError("Failed to update email address");
  }
}
