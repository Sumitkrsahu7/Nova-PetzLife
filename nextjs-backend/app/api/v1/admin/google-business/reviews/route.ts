import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT id, author_name, author_photo_url, rating, relative_time_description,
              review_text, is_featured, review_timestamp
       FROM google_reviews
       WHERE rating >= 4
       ORDER BY is_featured DESC, review_timestamp DESC, id DESC`
    );

    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        authorName: r.author_name,
        authorPhotoUrl: r.author_photo_url,
        rating: Number(r.rating),
        relativeTime: r.relative_time_description,
        reviewText: r.review_text || "",
        isFeatured: Boolean(r.is_featured),
        reviewTimestamp: r.review_timestamp,
      })),
      "Google reviews fetched"
    );
  } catch (err) {
    console.error("Admin Google reviews GET error:", err);
    return serverError("Failed to fetch Google reviews");
  }
}
