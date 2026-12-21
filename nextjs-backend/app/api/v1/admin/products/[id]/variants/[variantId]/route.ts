import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool } from "@/lib/db";
import {
  buildCombinationKey,
  buildVariantDisplayName,
  normalizeAttributesMap,
  validateVariantPricing,
} from "@/lib/variants";
import type { RowDataPacket } from "mysql2/promise";

const patchVariantSchema = z.object({
  sku: z.string().trim().min(1).max(100).optional(),
  barcode: z.string().trim().max(100).optional().nullable(),
  attributes: z.record(z.string(), z.string()).optional(),
  variantName: z.string().trim().min(1).max(255).optional(),
  sellingPrice: z.coerce.number().positive().optional(),
  mrp: z.coerce.number().positive().optional().nullable(),
  costPrice: z.coerce.number().min(0).optional().nullable(),
  stock: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; variantId: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id, variantId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(variantId)) {
    return badRequest("Invalid product or variant ID");
  }
  const productId = Number(id);
  const vId = Number(variantId);

  const body = await request.json().catch(() => null);
  const parsed = patchVariantSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0]?.message || "Invalid variant update payload");
  }
  const d = parsed.data;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1 FOR UPDATE",
      [vId, productId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return notFound("Variant not found for this product");
    }
    const cur = rows[0];

    if (d.sku && d.sku.toLowerCase() !== String(cur.sku).toLowerCase()) {
      const [skuDup] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM product_variants WHERE LOWER(sku) = LOWER(?) AND id != ? LIMIT 1",
        [d.sku, vId]
      );
      if (skuDup.length > 0) {
        await conn.rollback();
        return fail(`SKU '${d.sku}' is already in use`, 409);
      }
    }

    const curSelling = cur.discounted_price !== null ? Number(cur.discounted_price) : Number(cur.price);
    const curMrp = cur.mrp !== undefined && cur.mrp !== null ? Number(cur.mrp) : Number(cur.price);
    const priceCheck = validateVariantPricing({
      sellingPrice: d.sellingPrice ?? curSelling,
      mrp: d.mrp !== undefined ? d.mrp : curMrp,
      costPrice: d.costPrice !== undefined ? d.costPrice : (cur.cost_price !== null ? Number(cur.cost_price) : null),
    });
    if (!priceCheck.ok) {
      await conn.rollback();
      return badRequest(priceCheck.error || "Invalid pricing");
    }

    let comboKey = cur.combination_key ? String(cur.combination_key) : null;
    let attrsJson = cur.attributes_json ? String(cur.attributes_json) : "{}";
    let variantName = d.variantName ?? String(cur.variant_name);
    if (d.attributes) {
      const norm = normalizeAttributesMap(d.attributes);
      attrsJson = JSON.stringify(norm);
      comboKey = buildCombinationKey(norm);
      if (!d.variantName) {
        variantName = buildVariantDisplayName(norm) || variantName;
      }
    }

    await conn.execute(
      `UPDATE product_variants
       SET sku = ?, barcode = ?, variant_name = ?, attributes_json = ?, combination_key = ?,
           price = ?, mrp = ?, discounted_price = ?, cost_price = ?,
           image_url = ?, is_active = ?, sort_order = ?, updated_at = NOW()
       WHERE id = ? AND product_id = ?`,
      [
        d.sku ?? cur.sku,
        d.barcode !== undefined ? d.barcode : cur.barcode,
        variantName,
        attrsJson,
        comboKey,
        priceCheck.mrp,
        priceCheck.mrp,
        priceCheck.sellingPrice < priceCheck.mrp ? priceCheck.sellingPrice : null,
        priceCheck.costPrice,
        d.imageUrl !== undefined ? d.imageUrl : cur.image_url,
        d.isActive !== undefined ? (d.isActive ? 1 : 0) : cur.is_active,
        d.sortOrder !== undefined ? d.sortOrder : (cur.sort_order ?? 0),
        vId,
        productId,
      ]
    );

    if (d.stock !== undefined) {
      await conn.execute(
        "UPDATE inventory SET available_stock = ?, current_stock = ? + COALESCE(reserved_stock, 0), updated_at = NOW() WHERE variant_id = ?",
        [d.stock, d.stock, vId]
      );
    }

    await conn.commit();
    return ok({ id: vId, productId }, "Variant updated");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin variant PATCH error:", err);
    return serverError("Failed to update variant");
  } finally {
    conn.release();
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; variantId: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id, variantId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(variantId)) {
    return badRequest("Invalid product or variant ID");
  }
  const productId = Number(id);
  const vId = Number(variantId);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [refRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
      "SELECT COUNT(*) AS cnt FROM order_items WHERE variant_id = ?",
      [vId]
    );
    if (Number(refRows[0]?.cnt || 0) > 0) {
      await conn.rollback();
      return fail(
        "Cannot delete a variant referenced by existing orders. Deactivate it instead.",
        409
      );
    }

    await conn.execute("DELETE FROM inventory WHERE variant_id = ?", [vId]);
    const [res] = await conn.execute<RowDataPacket[] & { affectedRows: number }>(
      "DELETE FROM product_variants WHERE id = ? AND product_id = ?",
      [vId, productId]
    );
    if (!res.affectedRows) {
      await conn.rollback();
      return notFound("Variant not found");
    }

    await conn.commit();
    return ok({ deleted: true, id: vId }, "Variant deleted");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin variant DELETE error:", err);
    return serverError("Failed to delete variant");
  } finally {
    conn.release();
  }
}
