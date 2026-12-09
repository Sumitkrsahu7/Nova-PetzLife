import { NextRequest } from "next/server";
import { ok, parseSafeInt, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 100);
    const category = sp.get("category")?.trim();
    const brand = sp.get("brand")?.trim();
    const petType = sp.get("petType")?.trim();
    const search = sp.get("search")?.trim() || sp.get("q")?.trim();
    const featured = sp.get("featured");
    const sort = sp.get("sort") || "newest";

    const where: string[] = [
      "p.is_active = 1",
      "COALESCE(p.is_archived, 0) = 0",
    ];
    const params: unknown[] = [];

    if (category) {
      where.push("(c.slug = ? OR c.id = ?)");
      params.push(category, Number(category) || 0);
    }
    if (brand) {
      where.push("(b.slug = ? OR b.id = ?)");
      params.push(brand, Number(brand) || 0);
    }
    if (petType) {
      where.push("UPPER(p.pet_type) = UPPER(?)");
      params.push(petType);
    }
    if (featured === "true" || featured === "1") {
      where.push("p.is_featured = 1");
    }
    if (search) {
      const like = `%${search}%`;
      where.push(
        "(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ? OR b.name LIKE ?)"
      );
      params.push(like, like, like, like);
    }

    const whereSql = where.join(" AND ");

    let orderBy = "p.created_at DESC, p.id DESC";
    if (sort === "price_asc") {
      orderBy = "COALESCE(p.discounted_price, p.base_price) ASC";
    } else if (sort === "price_desc") {
      orderBy = "COALESCE(p.discounted_price, p.base_price) DESC";
    } else if (sort === "name_asc") {
      orderBy = "p.name ASC";
    }

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ${whereSql}`,
      params
    );
    const totalElements = Number(countRow?.total || 0);

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    const content = await hydrateProducts(rows);

    return ok(
      {
        content,
        page,
        size,
        totalElements,
        totalPages: Math.ceil(totalElements / size),
      },
      "Products fetched"
    );
  } catch (err) {
    console.error("Products list error:", err);
    return serverError("Failed to fetch products");
  }
}
