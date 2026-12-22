import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updateSchema = z.object({
  name: z.string().trim().min(1, "Product name is required").max(255),
  sku: z.string().trim().min(1).max(100).optional(),
  description: z.string().optional().nullable(),
  basePrice: z.coerce.number().positive("MRP / Base price must be greater than zero"),
  discountedPrice: z.coerce.number().positive("Selling price must be greater than zero").optional().nullable(),
  brandId: z.coerce.number().int().positive().optional().nullable(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  petType: z.string().trim().max(50).optional().nullable(),
  lifeStage: z.string().trim().max(50).optional().nullable(),
  productType: z.string().trim().max(100).optional().nullable(),
  isActive: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_VIEW",
    "PRODUCT_CREATE",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");

  try {
    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.id = ? LIMIT 1`,
      [Number(id)]
    );
    if (rows.length === 0) return notFound("Product not found");
    const [product] = await hydrateProducts(rows, { includeExactStock: true });
    return ok(product, "Product fetched");
  } catch (err) {
    console.error("Admin product GET error:", err);
    return serverError("Failed to fetch product");
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");

  const body = await request.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid product update payload";
    return badRequest(firstIssue);
  }

  const productId = Number(id);
  const d = parsed.data;
  if (d.discountedPrice !== undefined && d.discountedPrice !== null && d.discountedPrice > d.basePrice) {
    return badRequest("Selling price cannot exceed MRP / Base price");
  }

  try {
    const existing = await queryOne<RowDataPacket & { id: number; name: string; sku: string; base_price: number; discounted_price: number | null }>(
      "SELECT id, name, sku, base_price, discounted_price FROM products WHERE id = ? LIMIT 1",
      [productId]
    );
    if (!existing) return notFound("Product not found");

    if (d.sku && d.sku.toUpperCase() !== String(existing.sku || "").toUpperCase()) {
      const dupSku = await queryOne<RowDataPacket & { id: number }>(
        "SELECT id FROM products WHERE UPPER(sku) = UPPER(?) AND id <> ? LIMIT 1",
        [d.sku, productId]
      );
      if (dupSku) {
        return badRequest(`SKU "${d.sku}" is already used by another product`);
      }
    }

    await execute(
      `UPDATE products
       SET name = ?,
           sku = COALESCE(?, sku),
           description = ?,
           base_price = ?,
           discounted_price = ?,
           brand_id = COALESCE(?, brand_id),
           category_id = COALESCE(?, category_id),
           pet_type = COALESCE(?, pet_type),
           life_stage = COALESCE(?, life_stage),
           product_type = COALESCE(?, product_type),
           is_active = COALESCE(?, is_active),
           is_featured = COALESCE(?, is_featured),
           updated_at = NOW()
       WHERE id = ?`,
      [
        d.name.trim(),
        d.sku ? d.sku.trim() : null,
        d.description !== undefined ? (d.description?.trim() || null) : null,
        d.basePrice,
        d.discountedPrice ?? null,
        d.brandId ?? null,
        d.categoryId ?? null,
        d.petType !== undefined ? (d.petType || null) : null,
        d.lifeStage !== undefined ? (d.lifeStage || null) : null,
        d.productType !== undefined ? (d.productType || null) : null,
        d.isActive !== undefined ? (d.isActive ? 1 : 0) : null,
        d.isFeatured !== undefined ? (d.isFeatured ? 1 : 0) : null,
        productId,
      ]
    );

    try {
      await execute(
        `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
         VALUES ('PRODUCT', ?, 'PRODUCT_UPDATED', ?, ?, ?, ?, NOW())`,
        [
          productId,
          auth.user.email,
          JSON.stringify({
            name: existing.name,
            sku: existing.sku,
            basePrice: Number(existing.base_price),
            discountedPrice: existing.discounted_price !== null ? Number(existing.discounted_price) : null,
          }),
          JSON.stringify({
            name: d.name.trim(),
            sku: d.sku || existing.sku,
            basePrice: d.basePrice,
            discountedPrice: d.discountedPrice ?? null,
          }),
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
        ]
      );
    } catch {
      // Non-blocking audit log
    }

    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.id = ? LIMIT 1`,
      [productId]
    );
    const [updatedProduct] = await hydrateProducts(rows, { includeExactStock: true });
    return ok(updatedProduct || { id: productId, ...d }, "Product updated");
  } catch (err) {
    console.error("Admin product PUT error:", err);
    return serverError("Failed to update product");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");
  const productId = Number(id);

  try {
    const existing = await queryOne<
      RowDataPacket & {
        id: number;
        sku: string;
        name: string;
        is_archived: number | null;
        is_active: number;
      }
    >(
      "SELECT id, sku, name, is_archived, is_active FROM products WHERE id = ? LIMIT 1",
      [productId]
    );
    if (!existing) return notFound("Product not found");

    if (existing.is_archived) {
      return ok(
        { id: productId, isArchived: true, alreadyArchived: true },
        "Product is already archived"
      );
    }

    // Archive product cleanly to preserve historical order_items references
    await execute(
      `UPDATE products
       SET is_active = 0, is_archived = 1, archived_at = NOW(), archived_by = ?, updated_at = NOW()
       WHERE id = ?`,
      [auth.user.email, productId]
    );

    try {
      await execute(
        `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
         VALUES ('PRODUCT', ?, 'PRODUCT_ARCHIVED', ?, ?, ?, ?, NOW())`,
        [
          productId,
          auth.user.email,
          JSON.stringify({
            isArchived: false,
            isActive: Boolean(existing.is_active),
            sku: existing.sku,
            name: existing.name,
          }),
          JSON.stringify({
            isArchived: true,
            isActive: false,
            sku: existing.sku,
            name: existing.name,
          }),
          request.headers.get("x-forwarded-for") || "127.0.0.1",
        ]
      );
    } catch {}

    return ok({ id: productId, isArchived: true }, "Product archived");
  } catch (err) {
    console.error("Admin product DELETE error:", err);
    return serverError("Failed to archive product");
  }
}
