import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import { EMAIL_OTP_COOLDOWN_SECONDS, issueEmailOtp } from "@/lib/email-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const sendSchema = z.object({
  email: z.string().email("Valid email address is required").max(255),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "send-email-otp", 10, 60_000);
  if (!rl.allowed) {
    return fail("Too many OTP requests. Please wait before trying again.", 429);
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message || "Valid email is required");
    }

    const email = parsed.data.email.trim().toLowerCase();
    const cooldownRl = await checkRateLimitDistributed(
      request,
      "send-email-otp-cooldown",
      1,
      EMAIL_OTP_COOLDOWN_SECONDS * 1000,
      email
    );
    if (!cooldownRl.allowed) {
      const retryAfterSeconds = Math.max(
        1,
        cooldownRl.retryAfterSec || EMAIL_OTP_COOLDOWN_SECONDS
      );
      return fail(
        `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
        429,
        { retryAfterSeconds }
      );
    }

    const existing = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
      [email]
    );
    if (existing) {
      await new Promise((r) => setTimeout(r, 60 + Math.floor(Math.random() * 60)));
      // Generic response prevents unauthenticated email enumeration
      return ok(
        {
          email,
          otpSent: true,
          cooldownSeconds: EMAIL_OTP_COOLDOWN_SECONDS,
        },
        "If this email is eligible for registration, a verification OTP has been sent."
      );
    }

    const res = await issueEmailOtp(email, "REGISTER");
    if (!res.ok) {
      return fail(
        `Please wait ${res.retryAfterSeconds ?? EMAIL_OTP_COOLDOWN_SECONDS}s before requesting another OTP.`,
        429,
        { retryAfterSeconds: res.retryAfterSeconds ?? EMAIL_OTP_COOLDOWN_SECONDS }
      );
    }

    return ok(
      {
        email,
        otpSent: true,
        cooldownSeconds: EMAIL_OTP_COOLDOWN_SECONDS,
      },
      "If this email is eligible for registration, a verification OTP has been sent."
    );
  } catch (err) {
    console.error("Send register OTP error:", err);
    return serverError("Failed to send verification OTP");
  }
}
