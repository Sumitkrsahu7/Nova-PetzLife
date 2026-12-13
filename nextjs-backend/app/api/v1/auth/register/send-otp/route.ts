import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import { issueEmailOtp } from "@/lib/email-otp";
import type { RowDataPacket } from "mysql2/promise";

const sendSchema = z.object({
  email: z.string().email("Valid email address is required").max(255),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message || "Valid email is required");
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await queryOne<RowDataPacket>(
      "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
      [email]
    );
    if (existing) {
      return fail("An account with this email already exists", 409);
    }

    const res = await issueEmailOtp(email, "REGISTER");
    return ok(
      { email, otpSent: true, channel: res.channel },
      "Verification OTP sent to your email address"
    );
  } catch (err) {
    console.error("Send register OTP error:", err);
    return serverError("Failed to send verification OTP");
  }
}
