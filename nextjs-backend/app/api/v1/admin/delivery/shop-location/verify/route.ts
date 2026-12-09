import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => ({}));
  const isVerified = body?.isVerified !== false;

  try {
    await execute(
      "UPDATE shop_location SET is_verified = ?, verified_at = IF(? = 1, NOW(), verified_at), updated_at = NOW()",
      [isVerified ? 1 : 0, isVerified ? 1 : 0]
    );
    return ok({ isVerified }, "Shop location verification updated");
  } catch (err) {
    console.error("Admin shop location verify error:", err);
    return serverError("Failed to verify shop location");
  }
}
