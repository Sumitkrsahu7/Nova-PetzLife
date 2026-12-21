import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updateSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional().nullable(),
  basePrice: z.coerce.number().min(0),
  discountedPrice: z.coerce.number().min(0).optional().nullable(),
  brandId: z.coerce.number().int().positive().optional().nullable(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  petType: z.string().max(50).optional().nullable(),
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
  if (!parsed.success) return badRequest("Invalid product update payload");

  try {
    const d = parsed.data;
    const res = await execute(
      `UPDATE products
       SET name = ?, description = COALESCE(?, description), base_price = ?, discounted_price = ?,
           brand_id = COALESCE(?, brand_id), category_id = COALESCE(?, category_id),
           pet_type = COALESCE(?, pet_type),
           is_active = COALESCE(?, is_active),
           is_featured = COALESCE(?, is_featured),
           updated_at = NOW()
       WHERE id = ?`,
      [
        d.name.trim(),
        d.description ?? null,
        d.basePrice,
        d.discountedPrice ?? null,
        d.brandId ?? null,
        d.categoryId ?? null,
        d.petType ?? null,
        d.isActive !== undefined ? (d.isActive ? 1 : 0) : null,
        d.isFeatured !== undefined ? (d.isFeatured ? 1 : 0) : null,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Product not found");
    return ok({ id: Number(id), ...d }, "Product updated");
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
