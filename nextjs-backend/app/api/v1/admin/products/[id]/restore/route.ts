import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(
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

    if (!existing.is_archived) {
      return ok(
        {
          id: productId,
          isArchived: false,
          isActive: Boolean(existing.is_active),
          alreadyRestored: true,
        },
        "Product is already active"
      );
    }

    const skuConflict = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM products WHERE sku = ? AND id <> ? AND COALESCE(is_archived, 0) = 0 LIMIT 1",
      [existing.sku, productId]
    );
    if (skuConflict) {
      return fail(
        `Cannot restore product: SKU "${existing.sku}" is already used by another active product (#${skuConflict.id}).`,
        409
      );
    }

    await execute(
      `UPDATE products
       SET is_archived = 0, is_active = 1, archived_at = NULL, archived_by = NULL, updated_at = NOW()
       WHERE id = ?`,
      [productId]
    );

    try {
      await execute(
        `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
         VALUES ('PRODUCT', ?, 'PRODUCT_RESTORED', ?, ?, ?, ?, NOW())`,
        [
          productId,
          auth.user.email,
          JSON.stringify({
            isArchived: true,
            isActive: Boolean(existing.is_active),
            sku: existing.sku,
            name: existing.name,
          }),
          JSON.stringify({
            isArchived: false,
            isActive: true,
            sku: existing.sku,
            name: existing.name,
          }),
          request.headers.get("x-forwarded-for") || "127.0.0.1",
        ]
      );
    } catch {}

    return ok(
      { id: productId, isArchived: false, isActive: true },
      "Product restored to active catalog"
    );
  } catch (err) {
    console.error("Admin product restore error:", err);
    return serverError("Failed to restore product");
  }
}
