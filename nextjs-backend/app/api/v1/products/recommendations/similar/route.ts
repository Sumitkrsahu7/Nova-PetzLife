import { NextRequest } from "next/server";
import { ok, parseSafeInt, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const petType = sp.get("petType")?.trim();
    const limit = parseSafeInt(sp.get("limit"), 8, 1, 24);

    const where = ["p.is_active = 1", "COALESCE(p.is_archived, 0) = 0"];
    const params: unknown[] = [];
    if (petType) {
      where.push("LOWER(p.pet_type) LIKE LOWER(?)");
      params.push(`%${petType}%`);
    }

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ${where.join(" AND ")}
       ORDER BY p.is_featured DESC, p.id DESC
       LIMIT ?`,
      [...params, limit]
    );

    const data = await hydrateProducts(rows);
    return ok(data, "Similar products fetched");
  } catch (err) {
    console.error("Similar products error:", err);
    return serverError("Failed to fetch similar products");
  }
}
