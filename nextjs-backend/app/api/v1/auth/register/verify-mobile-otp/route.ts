import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { INDIAN_MOBILE_REGEX, verifyMobileOtp } from "@/lib/mobile-otp";
import { checkRateLimitDistributed } from "@/lib/rate-limit";

const verifySchema = z.object({
  phone: z.string().regex(INDIAN_MOBILE_REGEX, "Valid 10-digit Indian mobile number is required"),
  otp: z.string().regex(/^\d{6}$/, "6-digit OTP is required"),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "verify-mobile-otp", 15, 60_000);
  if (!rl.allowed) {
    return fail("Too many OTP verification attempts. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message || "Valid mobile number and 6-digit OTP are required");
    }

    const check = await verifyMobileOtp(parsed.data.phone, "REGISTER", parsed.data.otp, false);
    if (!check.ok) {
      return badRequest(check.reason || "Invalid or expired OTP");
    }

    return ok({ verified: true, phone: parsed.data.phone }, "Mobile number verified");
  } catch (err) {
    console.error("Verify mobile OTP error:", err);
    return serverError("Failed to verify mobile OTP");
  }
}
