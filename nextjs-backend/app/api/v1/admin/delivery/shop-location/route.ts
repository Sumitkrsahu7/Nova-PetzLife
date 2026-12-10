import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const locationSchema = z.object({
  shopName: z.string().min(1).max(150),
  addressLine: z.string().min(1).max(255),
  city: z.string().min(1).max(100),
  state: z.string().min(1).max(100),
  country: z.string().min(1).max(100).optional().default("India"),
  pinCode: z.string().min(3).max(20),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  deliveryRadiusKm: z.coerce
    .number()
    .min(1, "Delivery radius must be at least 1 km")
    .max(999.99, "Delivery radius cannot exceed 999.99 km (database limit)"),
  googlePlaceId: z.string().max(150).optional().nullable(),
  directionsUrl: z.string().max(500).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
    );
    if (!row) return ok(null, "Shop location not configured");

    return ok(
      {
        id: Number(row.id),
        shopName: row.shop_name,
        addressLine: row.address_line,
        city: row.city,
        state: row.state,
        country: row.country,
        pinCode: row.pin_code,
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        deliveryRadiusKm: Number(row.delivery_radius_km),
        googlePlaceId: row.google_place_id,
        directionsUrl: row.directions_url,
        isVerified: Boolean(row.is_verified),
        verifiedAt: row.verified_at || null,
      },
      "Shop location fetched"
    );
  } catch (err) {
    console.error("Admin shop location GET error:", err);
    return serverError("Failed to fetch shop location");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = locationSchema.safeParse(body);
  if (!parsed.success) {
    const firstErr =
      parsed.error.issues[0]?.message || "Invalid shop location payload";
    return badRequest(firstErr, parsed.error.flatten().fieldErrors);
  }

  const d = parsed.data;
  try {
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM shop_location ORDER BY id DESC LIMIT 1"
    );

    if (existing) {
      await execute(
        `UPDATE shop_location
         SET shop_name = ?, address_line = ?, city = ?, state = ?, country = ?,
             pin_code = ?, latitude = ?, longitude = ?, delivery_radius_km = ?,
             google_place_id = COALESCE(?, google_place_id),
             directions_url = COALESCE(?, directions_url),
             updated_at = NOW()
         WHERE id = ?`,
        [
          d.shopName.trim(),
          d.addressLine.trim(),
          d.city.trim(),
          d.state.trim(),
          d.country.trim(),
          d.pinCode.trim(),
          d.latitude,
          d.longitude,
          d.deliveryRadiusKm,
          d.googlePlaceId ?? null,
          d.directionsUrl ?? null,
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO shop_location (
          shop_name, address_line, city, state, country, pin_code,
          latitude, longitude, delivery_radius_km, google_place_id, directions_url,
          is_verified, verified_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
        [
          d.shopName.trim(),
          d.addressLine.trim(),
          d.city.trim(),
          d.state.trim(),
          d.country.trim(),
          d.pinCode.trim(),
          d.latitude,
          d.longitude,
          d.deliveryRadiusKm,
          d.googlePlaceId ?? null,
          d.directionsUrl ?? null,
        ]
      );
    }

    return ok({ ...d, isVerified: true }, "Shop location updated");
  } catch (err) {
    console.error("Admin shop location PUT error:", err);
    return serverError("Failed to update shop location");
  }
}
