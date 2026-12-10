import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; imageId: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id, imageId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(imageId)) {
    return badRequest("Invalid product or image ID");
  }

  try {
    const res = await execute(
      "DELETE FROM product_images WHERE id = ? AND product_id = ?",
      [Number(imageId), Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Product image not found");
    return ok(null, "Product image deleted");
  } catch (err) {
    console.error("Admin product image DELETE error:", err);
    return serverError("Failed to delete product image");
  }
}
