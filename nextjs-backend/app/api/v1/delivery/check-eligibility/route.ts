import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import {
  evaluateDeliveryEligibility,
  haversineDistanceKm,
} from "@/lib/delivery";
import type { RowDataPacket } from "mysql2/promise";

const checkSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  orderSubtotal: z.coerce.number().min(0).optional().default(0),
});

interface ShopRow extends RowDataPacket {
  latitude: string | number;
  longitude: string | number;
  delivery_radius_km: string | number;
}

interface DeliverySettingsRow extends RowDataPacket {
  delivery_charge: string | number;
  free_delivery_threshold: string | number;
  min_order_value: string | number;
  prep_time_minutes: number;
  is_delivery_enabled: number;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = checkSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid latitude and longitude are required");
    }

    const [shop, settings] = await Promise.all([
      queryOne<ShopRow>(
        "SELECT latitude, longitude, delivery_radius_km FROM shop_location ORDER BY id DESC LIMIT 1"
      ),
      queryOne<DeliverySettingsRow>(
        "SELECT * FROM delivery_settings ORDER BY id DESC LIMIT 1"
      ),
    ]);

    const shopLat = shop ? Number(shop.latitude) : 8.5241;
    const shopLon = shop ? Number(shop.longitude) : 76.9366;
    const maxRadiusKm = shop ? Number(shop.delivery_radius_km) : 20;

    const distanceKm = haversineDistanceKm(
      shopLat,
      shopLon,
      parsed.data.latitude,
      parsed.data.longitude
    );

    const result = evaluateDeliveryEligibility(
      distanceKm,
      maxRadiusKm,
      parsed.data.orderSubtotal,
      settings
        ? {
            deliveryCharge: Number(settings.delivery_charge),
            freeDeliveryThreshold: Number(settings.free_delivery_threshold),
            minOrderValue: Number(settings.min_order_value),
            prepTimeMinutes: Number(settings.prep_time_minutes),
            isDeliveryEnabled: Boolean(settings.is_delivery_enabled),
          }
        : {
            deliveryCharge: 49,
            freeDeliveryThreshold: 500,
            minOrderValue: 0,
            prepTimeMinutes: 45,
            isDeliveryEnabled: true,
          }
    );

    return ok(
      {
        ...result,
        isEligible: result.eligible,
        deliveryRadiusKm: maxRadiusKm,
      },
      "Delivery eligibility checked"
    );
  } catch (err) {
    console.error("Delivery eligibility error:", err);
    return serverError("Failed to check delivery eligibility");
  }
}
