import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { fail, ok, serverError, unauthorized } from "@/lib/api-response";
import { evaluateInventoryAlerts } from "@/lib/inventory-alerts";

function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const expectedSecret = (process.env.INVENTORY_CRON_SECRET || "").trim();
  if (expectedSecret.length < 16) {
    return fail("Scheduled inventory cron is not configured", 503);
  }

  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const cronHeader = (request.headers.get("x-cron-secret") || "").trim();
  const provided = bearerToken || cronHeader;

  if (!timingSafeSecretMatch(provided, expectedSecret)) {
    return unauthorized("Invalid scheduled cron secret");
  }

  try {
    const result = await evaluateInventoryAlerts({
      triggerSource: "SCHEDULED",
      triggeredBy: "cron",
    });
    return ok(result, "Scheduled inventory alert evaluation completed");
  } catch (err) {
    console.error("Scheduled inventory cron error:", err);
    return serverError("Scheduled inventory alert evaluation failed");
  }
}
