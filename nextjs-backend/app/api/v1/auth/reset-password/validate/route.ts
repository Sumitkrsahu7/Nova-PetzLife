import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { verifyEmailOtp } from "@/lib/email-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";

const validateSchema = z.object({
  email: z.string().email().max(255),
  otp: z.string().regex(/^\d{6}$/, "6-digit OTP is required"),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "reset-password-validate", 15, 60_000);
  if (!rl.allowed) {
    return fail("Too many OTP verification attempts. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = validateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid email and 6-digit OTP are required");
    }

    const check = await verifyEmailOtp(
      parsed.data.email,
      "RESET_PASSWORD",
      parsed.data.otp,
      false
    );
    if (!check.ok) {
      return badRequest(check.reason || "Invalid or expired OTP");
    }
    return ok({ valid: true }, "OTP verified");
  } catch (err) {
    console.error("Validate reset OTP error:", err);
    return serverError("Failed to validate OTP");
  }
}
