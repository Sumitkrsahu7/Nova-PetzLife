import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import { issueEmailOtp } from "@/lib/email-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const forgotSchema = z.object({
  email: z.string().email("Valid email address is required").max(255),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "forgot-password", 5, 60_000);
  if (!rl.allowed) {
    return fail("Too many password reset requests. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid email address is required");
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE LOWER(email) = ? AND is_active = 1 LIMIT 1",
      [email]
    );

    if (user) {
      await issueEmailOtp(email, "RESET_PASSWORD");
    }

    return ok(
      { sent: true },
      "If an account exists for this email, a 6-digit OTP has been sent."
    );
  } catch (err) {
    console.error("Forgot password OTP error:", err);
    return serverError("Failed to process password reset request");
  }
}
