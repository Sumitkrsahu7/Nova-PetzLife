import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import {
  INDIAN_MOBILE_REGEX,
  issueMobileOtp,
  MOBILE_OTP_COOLDOWN_SECONDS,
} from "@/lib/mobile-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const sendMobileSchema = z.object({
  phone: z
    .string()
    .regex(
      INDIAN_MOBILE_REGEX,
      "Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9)"
    ),
});

function jitterDelay(): Promise<void> {
  const ms = 60 + Math.floor(Math.random() * 60);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "send-mobile-otp", 15, 60_000);
  if (!rl.allowed) {
    return fail("Too many OTP requests. Please wait before trying again.", 429);
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = sendMobileSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        parsed.error.issues[0]?.message || "Valid 10-digit Indian mobile number is required"
      );
    }

    const phone = parsed.data.phone;
    const cooldownRl = await checkRateLimitDistributed(
      request,
      "send-mobile-otp-cooldown",
      1,
      MOBILE_OTP_COOLDOWN_SECONDS * 1000,
      phone
    );
    if (!cooldownRl.allowed) {
      const retryAfterSeconds = Math.max(
        1,
        cooldownRl.retryAfterSec || MOBILE_OTP_COOLDOWN_SECONDS
      );
      return fail(`Please wait ${retryAfterSeconds}s before resending OTP.`, 429, {
        retryAfterSeconds,
      });
    }

    const existing = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE phone = ? LIMIT 1",
      [phone]
    );
    if (existing) {
      await jitterDelay();
      return ok(
        {
          phone,
          otpSent: true,
          cooldownSeconds: MOBILE_OTP_COOLDOWN_SECONDS,
        },
        "If this mobile number is eligible for registration, a 6-digit OTP has been sent."
      );
    }

    const res = await issueMobileOtp(phone, "REGISTER");
    if (!res.ok) {
      return fail(res.reason || "Please wait before resending OTP", 429, {
        retryAfterSeconds: res.retryAfterSeconds ?? MOBILE_OTP_COOLDOWN_SECONDS,
      });
    }

    return ok(
      {
        phone,
        otpSent: true,
        cooldownSeconds: MOBILE_OTP_COOLDOWN_SECONDS,
      },
      "If this mobile number is eligible for registration, a 6-digit OTP has been sent."
    );
  } catch (err) {
    console.error("Send mobile OTP error:", err);
    return serverError("Failed to send mobile OTP");
  }
}
