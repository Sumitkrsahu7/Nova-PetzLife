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

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0 AND p.is_featured = 1
       ORDER BY p.id DESC
       LIMIT ?`,
      [limit]
    );

    const data = await hydrateProducts(rows);
    return ok(data, "Featured products fetched");
  } catch (err) {
    console.error("Featured products error:", err);
    return serverError("Failed to fetch featured products");
  }
}
