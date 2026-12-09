import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get("query")?.trim() || "";
    if (!q) return ok([], "No suggestions");

    const like = `%${q}%`;
    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.name, p.slug, p.base_price, p.discounted_price,
              b.name AS brand_name, c.name AS category_name,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.id ASC LIMIT 1) AS image_url
       FROM products p
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
         AND (p.name LIKE ? OR b.name LIKE ? OR c.name LIKE ? OR p.sku LIKE ?)
       ORDER BY p.is_featured DESC, p.id DESC
       LIMIT 8`,
      [like, like, like, like]
    );

    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        slug: r.slug,
        brandName: r.brand_name,
        categoryName: r.category_name,
        price: Number(r.discounted_price ?? r.base_price),
        imageUrl: r.image_url,
      })),
      "Product suggestions fetched"
    );
  } catch (err) {
    console.error("Product suggestions error:", err);
    return serverError("Failed to fetch product suggestions");
  }
}
