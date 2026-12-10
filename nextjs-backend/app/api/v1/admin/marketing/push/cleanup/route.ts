import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function DELETE(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const res = await execute("DELETE FROM push_subscriptions WHERE is_active = 0");
    return ok({ removedCount: res.affectedRows }, "Inactive push subscriptions cleaned up");
  } catch (err) {
    console.error("Admin push cleanup error:", err);
    return serverError("Failed to cleanup push subscriptions");
  }
}
