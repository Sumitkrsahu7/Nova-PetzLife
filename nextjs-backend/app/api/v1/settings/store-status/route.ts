import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET() {
  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT setting_key, setting_value FROM website_settings WHERE setting_key IN ('store_open', 'maintenance_mode', 'maintenance_message')"
    );
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[String(r.setting_key)] = String(r.setting_value ?? "");
    }
    return ok(
      {
        storeOpen: map.store_open !== "false" && map.store_open !== "0",
        maintenanceMode:
          map.maintenance_mode === "true" || map.maintenance_mode === "1",
        maintenanceMessage:
          map.maintenance_message ||
          "We are currently updating our store. Please check back shortly.",
      },
      "Store status fetched"
    );
  } catch (err) {
    console.error("Public store-status GET error:", err);
    return serverError("Failed to fetch store status");
  }
}
