import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { pool, query, queryOne } from "@/lib/db";
import { scoreProductMatch } from "@/lib/search";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const createProductSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).optional(),
  description: z.string().optional().nullable(),
  sku: z.string().min(1).max(100),
  brandId: z.coerce.number().int().positive().optional().nullable(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  basePrice: z.coerce.number().min(0),
  discountedPrice: z.coerce.number().min(0).optional().nullable(),
  petType: z.string().max(50).optional().nullable(),
  lifeStage: z.string().max(50).optional().nullable(),
  productType: z.string().max(100).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  initialStock: z.coerce.number().int().min(0).optional().default(10),
  imageUrl: z.string().max(500).optional().nullable(),
  imageUrls: z.array(z.string().max(500)).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_VIEW",
    "PRODUCT_CREATE",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 200);
    const search = sp.get("search")?.trim() || sp.get("query")?.trim();
    const categoryId = sp.get("categoryId")?.trim();
    const archivedParam = (sp.get("archived") || "").trim().toLowerCase();

    const where: string[] = [];
    if (archivedParam === "true" || archivedParam === "1") {
      where.push("COALESCE(p.is_archived, 0) = 1");
    } else if (archivedParam === "all") {
      where.push("1 = 1");
    } else {
      where.push("COALESCE(p.is_archived, 0) = 0");
    }
    const params: unknown[] = [];
    if (categoryId && /^\d+$/.test(categoryId)) {
      where.push("p.category_id = ?");
      params.push(Number(categoryId));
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
            barcode: string | null;
            pet_type: string | null;
            life_stage: string | null;
            product_type: string | null;
            is_featured: number | boolean;
            brand_name: string | null;
            category_name: string | null;
          }
        >
      >(
        `SELECT p.id, p.name, p.description, p.sku, p.barcode, p.pet_type, p.life_stage, p.product_type, p.is_featured,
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
              barcode: row.barcode,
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
      const pagedIds = ranked.slice(page * size, page * size + size).map((x) => x.id);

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

      const content = await hydrateProducts(pagedRows, { includeExactStock: true });
      return ok(
        { content, page, size, totalElements },
        "Admin products fetched"
      );
    }

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total FROM products p WHERE ${where.join(" AND ")}`,
      params
    );

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ${where.join(" AND ")}
       ORDER BY p.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    const content = await hydrateProducts(rows, { includeExactStock: true });
    return ok(
      {
        content,
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Admin products fetched"
    );
  } catch (err) {
    console.error("Admin products GET error:", err);
    return serverError("Failed to fetch admin products");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_CREATE",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const conn = await pool.getConnection();
  try {
    const body = await request.json().catch(() => null);
    const parsed = createProductSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        "Invalid product payload",
        parsed.error.flatten().fieldErrors
      );
    }

    const d = parsed.data;
    const slug =
      d.slug?.trim() ||
      `${d.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "")}-${Date.now()}`;

    await conn.beginTransaction();
    let brandId = d.brandId ?? null;
    if (!brandId) {
      const [bRows] = await conn.query<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM brands WHERE is_active = 1 ORDER BY id ASC LIMIT 1"
      );
      brandId = bRows[0]?.id ?? null;
    }
    let categoryId = d.categoryId ?? null;
    if (!categoryId) {
      const [cRows] = await conn.query<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM categories WHERE is_active = 1 ORDER BY id ASC LIMIT 1"
      );
      categoryId = cRows[0]?.id ?? null;
    }
    if (!brandId || !categoryId) {
      await conn.rollback();
      return badRequest("Valid brandId and categoryId are required");
    }

    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO products (
        brand_id, category_id, name, slug, description, sku,
        base_price, discounted_price, pet_type, life_stage, product_type,
        is_active, is_featured, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NOW(), NOW())`,
      [
        brandId,
        categoryId,
        d.name.trim(),
        slug,
        d.description || null,
        d.sku.trim(),
        d.basePrice,
        d.discountedPrice ?? null,
        d.petType || null,
        d.lifeStage || null,
        d.productType || null,
        d.isActive ? 1 : 0,
        d.isFeatured ? 1 : 0,
      ]
    );
    const productId = res.insertId;

    await conn.execute(
      `INSERT INTO inventory (
        product_id, variant_id, current_stock, available_stock, reserved_stock,
        min_stock_threshold, max_stock_threshold, damaged_stock, updated_at
      ) VALUES (?, NULL, ?, ?, 0, 5, 1000, 0, NOW())`,
      [productId, d.initialStock, d.initialStock]
    );

    const urlsToInsert =
      d.imageUrls && d.imageUrls.length > 0
        ? d.imageUrls.map((u) => u.trim()).filter(Boolean)
        : d.imageUrl
          ? [d.imageUrl.trim()]
          : [];

    for (let i = 0; i < urlsToInsert.length; i++) {
      await conn.execute(
        `INSERT INTO product_images (product_id, image_url, alt_text, display_order, is_primary, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())`,
        [productId, urlsToInsert[i], d.name.trim(), i, i === 0 ? 1 : 0]
      );
    }

    await conn.commit();
    return created({ id: productId, slug, ...d }, "Product created");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin products POST error:", err);
    return serverError("Failed to create product");
  } finally {
    conn.release();
  }
}
