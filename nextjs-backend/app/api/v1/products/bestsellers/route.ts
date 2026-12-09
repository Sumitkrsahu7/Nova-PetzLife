import { NextRequest } from "next/server";
import { ok, parseSafeInt, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const limit = parseSafeInt(
      request.nextUrl.searchParams.get("limit"),
      12,
      1,
      50
    );

    // Order by completed order volume + positive review score (matching backend bestseller logic)
    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug,
              COALESCE(oi_agg.sold_qty, 0) AS sold_qty,
              COALESCE(rv_agg.avg_rating, 0) AS avg_rating
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN (
         SELECT product_id, SUM(quantity) AS sold_qty
         FROM order_items
         GROUP BY product_id
       ) oi_agg ON oi_agg.product_id = p.id
       LEFT JOIN (
         SELECT product_id, AVG(rating) AS avg_rating
         FROM reviews
         WHERE status = 'APPROVED'
         GROUP BY product_id
       ) rv_agg ON rv_agg.product_id = p.id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
       ORDER BY sold_qty DESC, avg_rating DESC, p.is_featured DESC, p.id DESC
       LIMIT ?`,
      [limit]
    );

    const data = await hydrateProducts(rows);
    return ok(data, "Bestsellers fetched");
  } catch (err) {
    console.error("Bestsellers error:", err);
    return serverError("Failed to fetch bestsellers");
  }
}
