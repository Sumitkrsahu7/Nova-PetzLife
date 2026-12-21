import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["STORE_SETTINGS_EDIT", "MANAGE_DELIVERY"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM website_settings ORDER BY id DESC LIMIT 1"
    ).catch(() => null);

    return ok(
      {
        isShopOpen: row ? Boolean(row.is_shop_open ?? 1) : true,
        shopOpenTime: row?.shop_open_time || "09:00",
        shopCloseTime: row?.shop_close_time || "21:00",
        sundayOpenTime: row?.sunday_open_time || "10:00",
        sundayCloseTime: row?.sunday_close_time || "19:00",
        isDeliveryActive: row ? Boolean(row.is_delivery_active ?? 1) : true,
        deliveryStartTime: row?.delivery_start_time || "09:30",
        deliveryEndTime: row?.delivery_end_time || "20:30",
        deliverySpeedNotice:
          row?.delivery_speed_notice || "Express 2-hour local delivery across Trivandrum",
        storeTimingsSummary:
          row?.store_timings_summary || "Mon–Sat: 9:00 AM – 9:00 PM | Sun: 10:00 AM – 7:00 PM",
      },
      "Store status fetched"
    );
  } catch (err) {
    console.error("Admin store status GET error:", err);
    return serverError("Failed to fetch store status");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["STORE_SETTINGS_EDIT", "MANAGE_DELIVERY"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => ({}));
  try {
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM website_settings ORDER BY id DESC LIMIT 1"
    ).catch(() => null);

    if (existing) {
      await execute(
        `UPDATE website_settings
         SET is_shop_open = COALESCE(?, is_shop_open),
             is_delivery_active = COALESCE(?, is_delivery_active),
             updated_at = NOW()
         WHERE id = ?`,
        [
          body.isShopOpen !== undefined ? (body.isShopOpen ? 1 : 0) : null,
          body.isDeliveryActive !== undefined
            ? body.isDeliveryActive
              ? 1
              : 0
            : null,
          existing.id,
        ]
      ).catch(() => {});
    }

    return ok(body, "Store status updated");
  } catch (err) {
    console.error("Admin store status PUT error:", err);
    return serverError("Failed to update store status");
  }
}
