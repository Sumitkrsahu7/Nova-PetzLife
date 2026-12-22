import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const reorderSchema = z.array(z.coerce.number().int().positive());

export async function PUT(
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

  const body = await request.json().catch(() => null);
  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) return badRequest("Array of image IDs is required");

  try {
    const ids = parsed.data;
    for (let i = 0; i < ids.length; i++) {
      await execute(
        "UPDATE product_images SET display_order = ?, is_primary = ? WHERE id = ? AND product_id = ?",
        [i, i === 0 ? 1 : 0, ids[i], productId]
      );
    }

    const rows = await query<RowDataPacket[]>(
      `SELECT id, product_id, image_url, alt_text, display_order, is_primary
       FROM product_images
       WHERE product_id = ?
       ORDER BY is_primary DESC, display_order ASC, id ASC`,
      [productId]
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
      "Product images reordered"
    );
  } catch (err) {
    console.error("Admin product images reorder error:", err);
    return serverError("Failed to reorder product images");
  }
}
