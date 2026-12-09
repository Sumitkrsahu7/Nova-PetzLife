import { NextRequest } from "next/server";
import { notFound, ok, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query } from "@/lib/db";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  try {
    const { idOrSlug } = await context.params;
    const numericId = /^\d+$/.test(idOrSlug) ? Number(idOrSlug) : -1;

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
         AND (p.id = ? OR p.slug = ?)
       LIMIT 1`,
      [numericId, idOrSlug]
    );

    if (rows.length === 0) {
      return notFound("Product not found");
    }

    const [product] = await hydrateProducts(rows);
    return ok(product, "Product fetched");
  } catch (err) {
    console.error("Product detail error:", err);
    return serverError("Failed to fetch product");
  }
}
