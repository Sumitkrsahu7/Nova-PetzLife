import { NextRequest } from "next/server";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import {
  evaluateDeliveryEligibility,
  haversineDistanceKm,
} from "@/lib/delivery";
import type { RowDataPacket } from "mysql2/promise";

// Fast local coordinate lookup for Thiruvananthapuram PINs & localities
const TRIVANDRUM_PIN_COORDS: Record<string, [number, number]> = {
  "695001": [8.4875, 76.9525], // Thampanoor / GPO
  "695002": [8.4979, 76.9499], // Karamana
  "695003": [8.5284, 76.9533], // Kuravankonam / Kowdiar
  "695004": [8.5218, 76.9424], // Pattom / Kesavadasapuram
  "695005": [8.5288, 76.9602], // Ambalamukku / Peroorkada
  "695006": [8.5034, 76.9701], // Sasthamangalam
  "695010": [8.5105, 76.9636], // Vellayambalam
  "695011": [8.5325, 76.9277], // Ulloor
  "695012": [8.4912, 76.9766], // Poojappura
  "695014": [8.4998, 76.9587], // Vazhuthacaud
  "695015": [8.5345, 76.9585], // Peroorkada
  "695024": [8.4926, 76.9412], // Pettah
  "695581": [8.5686, 76.8731], // Kazhakootam
  "695582": [8.5581, 76.8816], // Technopark
};

const LOCALITY_COORDS: Array<[string, [number, number]]> = [
  ["kuravankonam", [8.5284, 76.9533]],
  ["ambalamukku", [8.5288, 76.9602]],
  ["kowdiar", [8.5249, 76.9612]],
  ["pattom", [8.5218, 76.9424]],
  ["kesavadasapuram", [8.5298, 76.9389]],
  ["vazhuthacaud", [8.4998, 76.9587]],
  ["sasthamangalam", [8.5034, 76.9701]],
  ["ulloor", [8.5325, 76.9277]],
  ["kazhakootam", [8.5686, 76.8731]],
  ["thiruvananthapuram", [8.5241, 76.9366]],
  ["trivandrum", [8.5241, 76.9366]],
];

async function geocodeAddress(body: Record<string, unknown>): Promise<[number, number] | null> {
  if (
    body.latitude !== undefined &&
    body.latitude !== null &&
    body.longitude !== undefined &&
    body.longitude !== null &&
    Number.isFinite(Number(body.latitude)) &&
    Number.isFinite(Number(body.longitude))
  ) {
    return [Number(body.latitude), Number(body.longitude)];
  }

  const pin = String(body.pincode || body.postalCode || "").trim();
  if (pin && TRIVANDRUM_PIN_COORDS[pin]) {
    return TRIVANDRUM_PIN_COORDS[pin];
  }

  const fullText = [
    body.fullAddress,
    body.addressLine1,
    body.streetArea,
    body.landmark,
    body.city,
    body.state,
    pin,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  for (const [kw, coords] of LOCALITY_COORDS) {
    if (fullText.includes(kw)) {
      return coords;
    }
  }

  // Fallback: OpenStreetMap Nominatim geocoding
  if (fullText.trim().length >= 3) {
    try {
      const q = encodeURIComponent(`${fullText}, India`);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`,
        {
          headers: { "User-Agent": "NovaPetzLife/1.0" },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (res.ok) {
        const arr = (await res.json()) as Array<{ lat: string; lon: string }>;
        if (arr.length > 0) {
          return [Number(arr[0].lat), Number(arr[0].lon)];
        }
      }
    } catch {
      // Ignore network timeout and fall through
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return badRequest("Address details are required");
    }

    const coords = await geocodeAddress(body);
    if (!coords) {
      return badRequest(
        "Could not verify address. Please ensure street name and PIN code are provided."
      );
    }

    const [shop, settings] = await Promise.all([
      queryOne<RowDataPacket>(
        "SELECT latitude, longitude, delivery_radius_km FROM shop_location ORDER BY id DESC LIMIT 1"
      ),
      queryOne<RowDataPacket>(
        "SELECT * FROM delivery_settings ORDER BY id DESC LIMIT 1"
      ),
    ]);

    const shopLat = shop ? Number(shop.latitude) : 8.5284;
    const shopLon = shop ? Number(shop.longitude) : 76.9533;
    const maxRadiusKm = shop ? Number(shop.delivery_radius_km) : 20;

    const distanceKm = haversineDistanceKm(
      shopLat,
      shopLon,
      coords[0],
      coords[1]
    );

    const result = evaluateDeliveryEligibility(
      distanceKm,
      maxRadiusKm,
      Number(body.orderSubtotal || 0),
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
        resolvedLatitude: coords[0],
        resolvedLongitude: coords[1],
      },
      "Delivery address checked"
    );
  } catch (err) {
    console.error("Check address delivery error:", err);
    return serverError("Failed to check delivery address");
  }
}
