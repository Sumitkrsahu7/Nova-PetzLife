import { NextRequest } from "next/server";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const apiKey =
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_PLACES_API_KEY ||
    "";
  if (!apiKey) {
    return badRequest(
      "Google Maps API Key is not configured (set GOOGLE_MAPS_API_KEY in Render Environment)"
    );
  }

  try {
    const shop = await queryOne<RowDataPacket & { google_place_id: string | null }>(
      "SELECT google_place_id FROM shop_location ORDER BY id DESC LIMIT 1"
    );
    const placeId =
      shop?.google_place_id || process.env.GOOGLE_PLACE_ID || "";
    if (!placeId) {
      return badRequest("Google Place ID is not configured in shop_location");
    }

    const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(
      placeId
    )}&fields=reviews,rating,user_ratings_total&key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url);
    const data = (await res.json()) as {
      status: string;
      result?: {
        reviews?: Array<{
          author_name: string;
          profile_photo_url?: string;
          rating: number;
          relative_time_description?: string;
          text?: string;
          time?: number;
        }>;
      };
    };

    if (data.status !== "OK") {
      return badRequest(`Google Places API returned status: ${data.status}`);
    }

    const reviews = data.result?.reviews || [];
    let syncedCount = 0;

    for (const rv of reviews) {
      // Ignore negative reviews (< 4 stars) per store policy
      if (Number(rv.rating || 0) < 4) continue;
      const gId = `${rv.author_name}_${rv.time || 0}`.slice(0, 150);
      const exists = await queryOne<RowDataPacket>(
        "SELECT id FROM google_reviews WHERE google_review_id = ? LIMIT 1",
        [gId]
      );
      if (!exists) {
        await execute(
          `INSERT INTO google_reviews (
            author_name, author_photo_url, rating, relative_time_description,
            review_text, google_review_id, review_timestamp, is_featured, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, FROM_UNIXTIME(?), 0, NOW())`,
          [
            rv.author_name,
            rv.profile_photo_url || null,
            rv.rating,
            rv.relative_time_description || null,
            rv.text || "",
            gId,
            rv.time || Math.floor(Date.now() / 1000),
          ]
        );
        syncedCount += 1;
      }
    }

    return ok({ syncedCount }, "Google reviews synced successfully");
  } catch (err) {
    console.error("Google sync error:", err);
    return serverError("Failed to sync Google reviews");
  }
}
