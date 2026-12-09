import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    await execute(
      "UPDATE shop_location SET is_verified = 1, verified_at = NOW(), updated_at = NOW()"
    );
    return ok({ isVerified: true }, "Shop location verified");
  } catch (err) {
    console.error("Admin shop location verify error:", err);
    return serverError("Failed to verify shop location");
  }
}
