import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { verifyEmailOtp } from "@/lib/email-otp";

const validateSchema = z.object({
  email: z.string().email().max(255),
  otp: z.string().regex(/^\d{6}$/, "6-digit OTP is required"),
});

export async function POST(request: NextRequest) {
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
