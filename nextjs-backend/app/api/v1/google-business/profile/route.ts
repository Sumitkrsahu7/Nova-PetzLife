import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface GoogleReviewRow extends RowDataPacket {
  id: number;
  author_name: string;
  author_photo_url: string | null;
  rating: number;
  relative_time_description: string | null;
  review_text: string | null;
  google_review_id: string | null;
  review_timestamp: Date | null;
  is_featured: number;
}

export async function GET() {
  try {
    // Filter out negative reviews (< 4 stars) per storefront policy
    const rows = await query<GoogleReviewRow[]>(
      `SELECT id, author_name, author_photo_url, rating, relative_time_description,
              review_text, google_review_id, review_timestamp, is_featured
       FROM google_reviews
       WHERE rating >= 4
       ORDER BY is_featured DESC, review_timestamp DESC, id DESC
       LIMIT 20`
    );

    const reviews = rows.map((r) => ({
      id: Number(r.id),
      authorName: r.author_name,
      authorPhotoUrl: r.author_photo_url,
      rating: Number(r.rating),
      relativeTimeDescription: r.relative_time_description,
      reviewText: r.review_text,
      googleReviewId: r.google_review_id,
      reviewTimestamp: r.review_timestamp,
      isFeatured: Boolean(r.is_featured),
    }));

    return ok(
      {
        businessName: "Novapetz (Petzlife)",
        rating: 4.8,
        totalReviews: Math.max(148, reviews.length),
        address:
          "Novapetz, Kuravankonam Junction, Kuravankonam Ambalamukku Rd, Thiruvananthapuram, Kerala 695003",
        reviews,
      },
      "Google business profile fetched"
    );
  } catch (err) {
    console.error("Google business profile error:", err);
    return serverError("Failed to fetch Google business profile");
  }
}
