import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const addImageSchema = z.object({
  imageUrl: z.string().min(1).max(500),
  altText: z.string().max(255).optional().nullable(),
  displayOrder: z.coerce.number().int().min(0).optional().default(0),
  isPrimary: z.boolean().optional().default(false),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_VIEW",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT id, product_id, image_url, alt_text, display_order, is_primary
       FROM product_images
       WHERE product_id = ?
       ORDER BY is_primary DESC, display_order ASC, id ASC`,
      [Number(id)]
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        productId: Number(r.product_id),
        imageUrl: r.image_url,
        altText: r.alt_text || "Product Image",
        displayOrder: Number(r.display_order || 0),
        isPrimary: Boolean(r.is_primary),
      })),
      "Product images fetched"
    );
  } catch (err) {
    console.error("Admin product images GET error:", err);
    return serverError("Failed to fetch product images");
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_CREATE",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");
  const productId = Number(id);

  const body = await request.json().catch(() => null);
  const parsed = addImageSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid image payload");

  try {
    const d = parsed.data;
    if (d.isPrimary) {
      await execute("UPDATE product_images SET is_primary = 0 WHERE product_id = ?", [
        productId,
      ]);
    }
    const res = await execute(
      `INSERT INTO product_images (product_id, image_url, alt_text, display_order, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        productId,
        d.imageUrl.trim(),
        d.altText?.trim() || "Product Image",
        d.displayOrder,
        d.isPrimary ? 1 : 0,
      ]
    );
    return created(
      {
        id: res.insertId,
        productId,
        imageUrl: d.imageUrl.trim(),
        altText: d.altText?.trim() || "Product Image",
        displayOrder: d.displayOrder,
        isPrimary: d.isPrimary,
      },
      "Product image added"
    );
  } catch (err) {
    console.error("Admin product images POST error:", err);
    return serverError("Failed to add product image");
  }
}
