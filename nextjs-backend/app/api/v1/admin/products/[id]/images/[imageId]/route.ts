import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; imageId: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id, imageId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(imageId)) {
    return badRequest("Invalid product or image ID");
  }
  const productId = Number(id);
  const imgId = Number(imageId);

  try {
    const existingImages = await query<(RowDataPacket & { id: number; is_primary: number })[]>(
      `SELECT id, is_primary FROM product_images WHERE product_id = ? ORDER BY display_order ASC, id ASC`,
      [productId]
    );
    const target = existingImages.find((img) => Number(img.id) === imgId);
    if (!target) return notFound("Product image not found");

    if (existingImages.length <= 2) {
      return badRequest("Products must retain at least 2 images (Front View and Back View).");
    }

    const res = await execute(
      "DELETE FROM product_images WHERE id = ? AND product_id = ?",
      [imgId, productId]
    );
    if (res.affectedRows === 0) return notFound("Product image not found");

    if (Number(target.is_primary) === 1) {
      const nextPrimary = await queryOne<RowDataPacket & { id: number }>(
        "SELECT id FROM product_images WHERE product_id = ? ORDER BY display_order ASC, id ASC LIMIT 1",
        [productId]
      );
      if (nextPrimary) {
        await execute("UPDATE product_images SET is_primary = 1 WHERE id = ?", [Number(nextPrimary.id)]);
      }
    }

    return ok(null, "Product image deleted");
  } catch (err) {
    console.error("Admin product image DELETE error:", err);
    return serverError("Failed to delete product image");
  }
}
