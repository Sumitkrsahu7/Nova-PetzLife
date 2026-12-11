import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import {
  INDIAN_MOBILE_REGEX,
  issueMobileOtp,
  MOBILE_OTP_COOLDOWN_SECONDS,
} from "@/lib/mobile-otp";
import { checkRateLimit } from "@/lib/rate-limit";
import type { RowDataPacket } from "mysql2/promise";

const sendMobileSchema = z.object({
  phone: z
    .string()
    .regex(
      INDIAN_MOBILE_REGEX,
      "Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9)"
    ),
});

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, "send-mobile-otp", 15, 60_000);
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
    const existing = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE phone = ? LIMIT 1",
      [phone]
    );
    if (existing) {
      return fail("An account with this mobile number already exists", 409);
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
        smsConfigured: Boolean(res.sent),
        channel: res.channel,
      },
      res.sent
        ? "Verification OTP sent to your mobile number."
        : "OTP generated. SMS gateway credentials are required in server configuration for live SMS delivery."
    );
  } catch (err) {
    console.error("Send mobile OTP error:", err);
    return serverError("Failed to send mobile OTP");
  }
}
