import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute } from "@/lib/db";

const replaceSchema = z.object({
  imageUrl: z.string().min(1).max(500),
});

export async function PUT(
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

  const body = await request.json().catch(() => null);
  const parsed = replaceSchema.safeParse(body);
  if (!parsed.success) return badRequest("Valid imageUrl is required");

  try {
    const res = await execute(
      "UPDATE product_images SET image_url = ? WHERE id = ? AND product_id = ?",
      [parsed.data.imageUrl.trim(), Number(imageId), Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Product image not found");
    return ok({ id: Number(imageId), imageUrl: parsed.data.imageUrl.trim() }, "Image replaced");
  } catch (err) {
    console.error("Admin product image replace error:", err);
    return serverError("Failed to replace product image");
  }
}
