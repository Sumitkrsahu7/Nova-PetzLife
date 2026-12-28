import { NextRequest } from "next/server";
import { ok, parseSafeInt, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query, queryOne } from "@/lib/db";
import { scoreProductMatch } from "@/lib/search";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 100);
    const category =
      sp.get("categorySlug")?.trim() || sp.get("category")?.trim();
    const brand = sp.get("brandSlug")?.trim() || sp.get("brand")?.trim();
    const petType = sp.get("petType")?.trim();
    const search =
      sp.get("query")?.trim() ||
      sp.get("search")?.trim() ||
      sp.get("q")?.trim();
    const featured = sp.get("featured");
    const inStockOnly = sp.get("inStockOnly") === "true";
    const sort = sp.get("sort") || "newest";

    const where: string[] = [
      "p.is_active = 1",
      "COALESCE(p.is_archived, 0) = 0",
    ];
    const params: unknown[] = [];

    if (category) {
      where.push(
        "(LOWER(c.slug) = LOWER(?) OR c.id = ? OR LOWER(c.slug) LIKE LOWER(?))"
      );
      params.push(category, Number(category) || 0, `%${category}%`);
    }
    if (brand) {
      where.push(
        "(LOWER(b.slug) = LOWER(?) OR b.id = ? OR LOWER(b.name) = LOWER(?))"
      );
      params.push(brand, Number(brand) || 0, brand.replace(/-/g, " "));
    }
    if (petType) {
      where.push("LOWER(p.pet_type) LIKE LOWER(?)");
      params.push(`%${petType}%`);
    }
    if (featured === "true" || featured === "1") {
      where.push("p.is_featured = 1");
    }
    if (inStockOnly) {
      where.push(
        "EXISTS (SELECT 1 FROM inventory inv WHERE inv.product_id = p.id AND inv.available_stock > 0)"
      );
    }
    if (search) {
      // Lightweight SQL eligibility filter + full JS scoring; hydrate only paged IDs
      const candidateRows = await query<
        Array<
          RowDataPacket & {
            id: number;
            name: string;
            description: string | null;
            sku: string | null;
            pet_type: string | null;
            life_stage: string | null;
            product_type: string | null;
            is_featured: number | boolean;
            brand_name: string | null;
            category_name: string | null;
          }
        >
      >(
        `SELECT p.id, p.name, p.description, p.sku, p.pet_type, p.life_stage, p.product_type, p.is_featured,
                b.name AS brand_name, c.name AS category_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE ${where.join(" AND ")}`,
        params
      );

      const ranked = candidateRows
        .map((row) => ({
          id: Number(row.id),
          score: scoreProductMatch(
            {
              name: row.name,
              description: row.description,
              sku: row.sku,
              brandName: row.brand_name,
              categoryName: row.category_name,
              petType: row.pet_type,
              lifeStage: row.life_stage,
              productType: row.product_type,
              isFeatured: row.is_featured,
            },
            search
          ),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || b.id - a.id);

      const totalElements = ranked.length;
      const pagedIds = ranked
        .slice(page * size, page * size + size)
        .map((x) => x.id);

      let pagedRows: ProductRow[] = [];
      if (pagedIds.length > 0) {
        const placeholders = pagedIds.map(() => "?").join(",");
        const fullRows = await query<ProductRow[]>(
          `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
                  c.name AS category_name, c.slug AS category_slug
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id
           LEFT JOIN brands b ON b.id = p.brand_id
           WHERE p.id IN (${placeholders})`,
          pagedIds
        );
        const byId = new Map(fullRows.map((r) => [Number(r.id), r]));
        pagedRows = pagedIds.map((id) => byId.get(id)).filter((r): r is ProductRow => Boolean(r));
      }

      const content = await hydrateProducts(pagedRows);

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
