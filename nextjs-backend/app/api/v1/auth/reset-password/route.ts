import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { hashPassword } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { verifyEmailOtp } from "@/lib/email-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const resetSchema = z.object({
  email: z.string().email("Valid email is required").max(255),
  otp: z.string().regex(/^\d{6}$/, "6-digit OTP is required"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(72),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "reset-password", 10, 60_000);
  if (!rl.allowed) {
    return fail("Too many password reset attempts. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        parsed.error.issues[0]?.message || "Invalid password reset details"
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const check = await verifyEmailOtp(
      email,
      "RESET_PASSWORD",
      parsed.data.otp,
      true
    );
    if (!check.ok) {
      return badRequest(check.reason || "Invalid or expired OTP");
    }

    const user = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
      [email]
    );
    if (!user) return notFound("Account not found");

    const newHash = await hashPassword(parsed.data.newPassword);
    await execute(
      "UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?",
      [newHash, user.id]
    );
    await execute("DELETE FROM refresh_tokens WHERE user_id = ?", [
      user.id,
    ]);

    return ok({ reset: true }, "Password updated successfully. You can now log in.");
  } catch (err) {
    console.error("Reset password error:", err);
    return serverError("Failed to reset password");
  }
}
