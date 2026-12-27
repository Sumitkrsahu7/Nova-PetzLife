import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { evaluateInventoryAlerts } from "@/lib/inventory-alerts";

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
    "STORE_SETTINGS_EDIT",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const result = await evaluateInventoryAlerts({
      triggerSource: "MANUAL",
      triggeredBy: auth.user.email,
    });
    return ok(result, "Inventory expiry and stock checks completed");
  } catch (err) {
    console.error("Manual inventory alert check error:", err);
    return serverError("Failed to run inventory alert checks");
  }
}
