import { NextRequest } from "next/server";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ productId: string }> }
) {
  try {
    const { productId } = await context.params;
    if (!/^\d+$/.test(productId)) return badRequest("Invalid product ID");
    const pid = Number(productId);

    const rows = await query<RowDataPacket[]>(
      `SELECT rating, COUNT(*) AS cnt
       FROM reviews
       WHERE product_id = ? AND status = 'APPROVED'
       GROUP BY rating`,
      [pid]
    );

    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let totalReviews = 0;
    let ratingSum = 0;

    for (const r of rows) {
      const star = Number(r.rating);
      const cnt = Number(r.cnt || 0);
      if (star >= 1 && star <= 5) {
        dist[star] = cnt;
        totalReviews += cnt;
        ratingSum += star * cnt;
      }
    }

    const averageRating =
      totalReviews > 0 ? Math.round((ratingSum / totalReviews) * 10) / 10 : 0;

    return ok(
      {
        productId: pid,
        averageRating,
        totalReviews,
        ratingDistribution: dist,
      },
      "Review summary fetched"
    );
  } catch (err) {
    console.error("Get review summary error:", err);
    return serverError("Failed to fetch review summary");
  }
}
