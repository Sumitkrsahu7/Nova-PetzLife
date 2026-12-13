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
      `UPDATE customer_marketing_consents
       SET whatsapp_opt_in = 0, whatsapp_withdrawn_at = NOW(), updated_at = NOW()
       WHERE customer_id = ?`,
      [ctx.customerId]
    );

    return ok({ whatsappOptIn: false }, "WhatsApp marketing consent withdrawn");
  } catch (err) {
    console.error("Withdraw WhatsApp consent error:", err);
    return serverError("Failed to withdraw WhatsApp consent");
  }
}
