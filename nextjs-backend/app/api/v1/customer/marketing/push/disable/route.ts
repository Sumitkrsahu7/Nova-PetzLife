import { NextRequest } from "next/server";
import { ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute } from "@/lib/db";

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    await execute(
      "UPDATE customer_marketing_consents SET push_opt_in = 0, updated_at = NOW() WHERE customer_id = ?",
      [ctx.customerId]
    );
    await execute(
      "UPDATE push_subscriptions SET is_active = 0 WHERE customer_id = ?",
      [ctx.customerId]
    );

    return ok({ pushOptIn: false }, "Push notifications disabled");
  } catch (err) {
    console.error("Disable push error:", err);
    return serverError("Failed to disable push notifications");
  }
}
