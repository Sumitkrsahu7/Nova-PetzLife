import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface ShopLocationRow extends RowDataPacket {
  id: number;
  shop_name: string;
  address_line: string;
  city: string;
  state: string;
  country: string;
  pin_code: string;
  google_place_id: string | null;
  latitude: string | number;
  longitude: string | number;
  delivery_radius_km: string | number;
  directions_url: string | null;
  is_verified: number;
}

export async function GET() {
  try {
    const row = await queryOne<ShopLocationRow>(
      "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
    );

    if (!row) {
      return ok(null, "Shop location not configured");
    }

    return ok(
      {
        id: Number(row.id),
        shopName: row.shop_name,
        addressLine: row.address_line,
        city: row.city,
        state: row.state,
        country: row.country,
        pinCode: row.pin_code,
        googlePlaceId: row.google_place_id,
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        deliveryRadiusKm: Number(row.delivery_radius_km),
        directionsUrl: row.directions_url,
        isVerified: Boolean(row.is_verified),
      },
      "Shop info fetched"
    );
  } catch (err) {
    console.error("Shop info error:", err);
    return serverError("Failed to fetch shop info");
  }
}
