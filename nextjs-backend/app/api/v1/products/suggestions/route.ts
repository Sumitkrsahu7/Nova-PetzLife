import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import { scoreProductMatch } from "@/lib/search";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get("query")?.trim() || "";
    if (!q) return ok([], "No suggestions");

    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.name, p.slug, p.sku, p.description,
              p.pet_type, p.life_stage, p.product_type,
              p.is_featured, p.base_price, p.discounted_price,
              b.name AS brand_name, c.name AS category_name
       FROM products p
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0`
    );

    const ranked = rows
      .map((r) => ({
        r,
        score: scoreProductMatch(
          {
            name: String(r.name || ""),
            description: r.description ? String(r.description) : null,
            sku: r.sku ? String(r.sku) : null,
            brandName: r.brand_name ? String(r.brand_name) : null,
            categoryName: r.category_name ? String(r.category_name) : null,
            petType: r.pet_type ? String(r.pet_type) : null,
            lifeStage: r.life_stage ? String(r.life_stage) : null,
            productType: r.product_type ? String(r.product_type) : null,
            isFeatured: Boolean(r.is_featured),
          },
          q
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    const imageByProduct = new Map<number, string>();
    if (ranked.length > 0) {
      const topIds = ranked.map(({ r }) => Number(r.id));
      const placeholders = topIds.map(() => "?").join(",");
      const imgRows = await query<RowDataPacket[]>(
        `SELECT product_id, image_url
         FROM product_images
         WHERE product_id IN (${placeholders})
         ORDER BY is_primary DESC, display_order ASC, id ASC`,
        topIds
      );
      for (const img of imgRows) {
        const pid = Number(img.product_id);
        if (!imageByProduct.has(pid) && img.image_url) {
          imageByProduct.set(pid, String(img.image_url));
        }
      }
    }

    return ok(
      ranked.map(({ r }) => ({
        id: Number(r.id),
        name: r.name,
        slug: r.slug,
        brandName: r.brand_name,
        categoryName: r.category_name,
        price: Number(r.discounted_price ?? r.base_price),
        imageUrl: imageByProduct.get(Number(r.id)) ?? null,
      })),
      "Product suggestions fetched"
    );
  } catch (err) {
    console.error("Product suggestions error:", err);
    return serverError("Failed to fetch product suggestions");
  }
}
