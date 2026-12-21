import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool, query, queryOne } from "@/lib/db";
import {
  buildCombinationKey,
  buildVariantDisplayName,
  computeDiscountPercent,
  ensureVariantSchema,
  normalizeAttributesMap,
  parseAttributesJson,
  validateVariantPricing,
} from "@/lib/variants";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const attributeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  values: z.array(z.string().trim().min(1).max(120)).min(1),
});

const variantItemSchema = z.object({
  id: z.coerce.number().int().positive().optional().nullable(),
  sku: z.string().trim().min(1).max(100),
  barcode: z.string().trim().max(100).optional().nullable(),
  attributes: z.record(z.string(), z.string()).default({}),
  variantName: z.string().trim().max(255).optional().nullable(),
  sellingPrice: z.coerce.number().positive(),
  mrp: z.coerce.number().positive().optional().nullable(),
  costPrice: z.coerce.number().min(0).optional().nullable(),
  stock: z.coerce.number().int().min(0).default(0),
  weightGrams: z.coerce.number().int().min(0).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
});

const syncVariantsSchema = z.object({
  hasVariants: z.boolean(),
  attributes: z.array(attributeSchema).default([]),
  variants: z.array(variantItemSchema).default([]),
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
  const productId = Number(id);

  try {
    await ensureVariantSchema();
    const product = await queryOne<RowDataPacket & { id: number; has_variants?: number }>(
      "SELECT id, has_variants FROM products WHERE id = ? LIMIT 1",
      [productId]
    );
    if (!product) return notFound("Product not found");

    const attrRows = await query<RowDataPacket[]>(
      `SELECT pva.id AS attribute_id, pva.name AS attribute_name, pvav.value_label
       FROM product_variant_attributes pva
       LEFT JOIN product_variant_attribute_values pvav ON pvav.attribute_id = pva.id
       WHERE pva.product_id = ?
       ORDER BY pva.display_order ASC, pva.id ASC, pvav.display_order ASC, pvav.id ASC`,
      [productId]
    ).catch(() => [] as RowDataPacket[]);

    const attrMap = new Map<string, string[]>();
    for (const r of attrRows) {
      const name = String(r.attribute_name);
      const list = attrMap.get(name) || [];
      if (r.value_label && !list.includes(String(r.value_label))) {
        list.push(String(r.value_label));
      }
      attrMap.set(name, list);
    }

    const variantRows = await query<RowDataPacket[]>(
      `SELECT pv.*, COALESCE(i.available_stock, 0) AS available_stock,
              COALESCE(i.reserved_stock, 0) AS reserved_stock,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.variant_id = pv.id) AS order_ref_count
       FROM product_variants pv
       LEFT JOIN inventory i ON i.variant_id = pv.id
       WHERE pv.product_id = ?
       ORDER BY pv.sort_order ASC, pv.id ASC`,
      [productId]
    );

    const variants = variantRows.map((v) => {
      const rawPrice = Number(v.price);
      const rawDisc = v.discounted_price !== null ? Number(v.discounted_price) : null;
      const rawMrp = v.mrp !== undefined && v.mrp !== null ? Number(v.mrp) : null;
      const sellingPrice = rawDisc !== null && rawDisc > 0 && rawDisc < rawPrice ? rawDisc : rawPrice;
      const mrp = rawMrp !== null && rawMrp >= sellingPrice ? rawMrp : Math.max(rawPrice, sellingPrice);
      const attrs = parseAttributesJson(v.attributes_json ? String(v.attributes_json) : null);

      return {
        id: Number(v.id),
        sku: String(v.sku),
        barcode: v.barcode ? String(v.barcode) : null,
        variantName: String(v.variant_name),
        attributes: attrs,
        combinationKey: v.combination_key ? String(v.combination_key) : buildCombinationKey(attrs),
        sellingPrice,
        mrp,
        costPrice: v.cost_price !== undefined && v.cost_price !== null ? Number(v.cost_price) : null,
        discountPercent: computeDiscountPercent(sellingPrice, mrp),
        stock: Number(v.available_stock || 0),
        reservedStock: Number(v.reserved_stock || 0),
        weightGrams: v.weight_grams !== null ? Number(v.weight_grams) : null,
        imageUrl: v.image_url ? String(v.image_url) : null,
        isActive: Boolean(v.is_active),
        sortOrder: Number(v.sort_order ?? 0),
        orderRefCount: Number(v.order_ref_count || 0),
      };
    });

    return ok(
      {
        productId,
        hasVariants: Boolean(product.has_variants || variants.length > 0),
        attributes: Array.from(attrMap.entries()).map(([name, values]) => ({ name, values })),
        variants,
      },
      "Product variants fetched"
    );
  } catch (err) {
    console.error("Admin product variants GET error:", err);
    return serverError("Failed to fetch product variants");
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_CREATE",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
    "MANAGE_PRICING",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid product ID");
  const productId = Number(id);

  const body = await request.json().catch(() => null);
  const parsed = syncVariantsSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0]?.message || "Invalid variant payload");
  }

  const { hasVariants, attributes, variants } = parsed.data;
  if (hasVariants && variants.length === 0) {
    return badRequest("At least one variant is required when Product with Variants is enabled");
  }

  // Validate SKUs, combinations, and pricing before opening DB write transaction
  const seenSkus = new Set<string>();
  const seenCombos = new Set<string>();
  const attrOrder = attributes.map((a) => a.name);

  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    const skuNorm = v.sku.toUpperCase();
    if (seenSkus.has(skuNorm)) {
      return fail(`Duplicate SKU in payload: ${v.sku}`, 409);
    }
    seenSkus.add(skuNorm);

    const attrs = normalizeAttributesMap(v.attributes);
    if (Object.keys(attrs).length === 0 && !v.variantName?.trim()) {
      return badRequest(`Variant #${i + 1} must specify attribute values or a variant name`);
    }

    const comboKey = Object.keys(attrs).length > 0
      ? buildCombinationKey(attrs)
      : `name=${v.variantName!.trim().toLowerCase()}`;
    if (seenCombos.has(comboKey)) {
      return fail(`Duplicate variant combination: ${buildVariantDisplayName(attrs, attrOrder) || v.variantName}`, 409);
    }
    seenCombos.add(comboKey);

    const priceCheck = validateVariantPricing({
      sellingPrice: v.sellingPrice,
      mrp: v.mrp,
      costPrice: v.costPrice,
    });
    if (!priceCheck.ok) {
      return badRequest(`Variant ${v.sku}: ${priceCheck.error}`);
    }
  }

  const conn = await pool.getConnection();
  try {
    await ensureVariantSchema();
    await conn.beginTransaction();

    const [prodRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM products WHERE id = ? LIMIT 1 FOR UPDATE",
      [productId]
    );
    if (prodRows.length === 0) {
      await conn.rollback();
      return notFound("Product not found");
    }

    await conn.execute("UPDATE products SET has_variants = ?, updated_at = NOW() WHERE id = ?", [
      hasVariants ? 1 : 0,
      productId,
    ]);

    // Check if any omitted existing variants are referenced by order_items
    const [existingVars] = await conn.query<(RowDataPacket & { id: number; sku: string })[]>(
      "SELECT id, sku FROM product_variants WHERE product_id = ?",
      [productId]
    );
    const keepIds = new Set(variants.map((v) => v.id).filter((x): x is number => Boolean(x)));
    for (const ev of existingVars) {
      if (!keepIds.has(Number(ev.id))) {
        const [refRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
          "SELECT COUNT(*) AS cnt FROM order_items WHERE variant_id = ?",
          [ev.id]
        );
        if (Number(refRows[0]?.cnt || 0) > 0) {
          await conn.rollback();
          return fail(
            `Variant ${ev.sku} is referenced by existing orders and cannot be deleted. Deactivate it instead.`,
            409
          );
        }
      }
    }

    // Rebuild normalized attribute & value definitions
    await conn.execute("DELETE FROM product_variant_attributes WHERE product_id = ?", [productId]);
    const attrIdMap = new Map<string, number>();
    const valIdMap = new Map<string, number>();

    for (let aIdx = 0; aIdx < attributes.length; aIdx++) {
      const a = attributes[aIdx];
      const [aRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO product_variant_attributes (product_id, name, display_order) VALUES (?, ?, ?)`,
        [productId, a.name, aIdx]
      );
      const attrId = aRes.insertId;
      attrIdMap.set(a.name.toLowerCase(), attrId);

      const uniqueVals = Array.from(new Set(a.values.map((x) => x.trim()).filter(Boolean)));
      for (let vIdx = 0; vIdx < uniqueVals.length; vIdx++) {
        const val = uniqueVals[vIdx];
        const [vRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO product_variant_attribute_values (attribute_id, value_label, display_order) VALUES (?, ?, ?)`,
          [attrId, val, vIdx]
        );
        valIdMap.set(`${attrId}:${val.toLowerCase()}`, vRes.insertId);
      }
    }

    // Delete removed unreferenced variants
    for (const ev of existingVars) {
      if (!keepIds.has(Number(ev.id))) {
        await conn.execute("DELETE FROM inventory WHERE variant_id = ?", [ev.id]);
        await conn.execute("DELETE FROM product_variants WHERE id = ? AND product_id = ?", [ev.id, productId]);
      }
    }

    // Upsert variants + inventory + attribute selections
    for (let idx = 0; idx < variants.length; idx++) {
      const v = variants[idx];
      const attrs = normalizeAttributesMap(v.attributes);
      const comboKey = Object.keys(attrs).length > 0
        ? buildCombinationKey(attrs)
        : `name=${v.variantName!.trim().toLowerCase()}`;
      const displayName = v.variantName?.trim() || buildVariantDisplayName(attrs, attrOrder) || v.sku;
      const pricing = validateVariantPricing({
        sellingPrice: v.sellingPrice,
        mrp: v.mrp,
        costPrice: v.costPrice,
      });

      // Check SKU uniqueness against other products/variants
      const [skuConflicts] = await conn.query<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM product_variants WHERE LOWER(sku) = LOWER(?) AND id != ? LIMIT 1",
        [v.sku, v.id ?? 0]
      );
      if (skuConflicts.length > 0) {
        await conn.rollback();
        return fail(`SKU '${v.sku}' is already in use by another variant`, 409);
      }

      const dbPrice = pricing.mrp;
      const dbDiscounted = pricing.sellingPrice < pricing.mrp ? pricing.sellingPrice : null;

      let variantId = v.id ? Number(v.id) : 0;
      if (variantId > 0) {
        const [uRes] = await conn.execute<ResultSetHeader>(
          `UPDATE product_variants
           SET sku = ?, barcode = ?, variant_name = ?, attributes_json = ?, combination_key = ?,
               price = ?, mrp = ?, discounted_price = ?, cost_price = ?,
               weight_grams = ?, image_url = ?, is_active = ?, sort_order = ?, updated_at = NOW()
           WHERE id = ? AND product_id = ?`,
          [
            v.sku,
            v.barcode ?? null,
            displayName,
            JSON.stringify(attrs),
            comboKey,
            dbPrice,
            pricing.mrp,
            dbDiscounted,
            pricing.costPrice,
            v.weightGrams ?? null,
            v.imageUrl ?? null,
            v.isActive ? 1 : 0,
            idx,
            variantId,
            productId,
          ]
        );
        if (uRes.affectedRows === 0) {
          await conn.rollback();
          return badRequest(`Variant ${variantId} does not belong to product ${productId}`);
        }
      } else {
        const [iRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO product_variants
             (product_id, sku, barcode, variant_name, attributes_json, combination_key, price, mrp, discounted_price, cost_price, weight_grams, image_url, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            productId,
            v.sku,
            v.barcode ?? null,
            displayName,
            JSON.stringify(attrs),
            comboKey,
            dbPrice,
            pricing.mrp,
            dbDiscounted,
            pricing.costPrice,
            v.weightGrams ?? null,
            v.imageUrl ?? null,
            v.isActive ? 1 : 0,
            idx,
          ]
        );
        variantId = iRes.insertId;
      }

      // Sync variant inventory row
      const [invRows] = await conn.query<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM inventory WHERE variant_id = ? LIMIT 1",
        [variantId]
      );
      if (invRows.length > 0) {
        await conn.execute(
          "UPDATE inventory SET available_stock = ?, current_stock = ? + COALESCE(reserved_stock, 0), updated_at = NOW() WHERE id = ?",
          [v.stock, v.stock, invRows[0].id]
        );
      } else {
        await conn.execute(
          `INSERT INTO inventory (product_id, variant_id, current_stock, reserved_stock, available_stock, min_stock_threshold, updated_at)
           VALUES (?, ?, ?, 0, ?, 5, NOW())`,
          [productId, variantId, v.stock, v.stock]
        );
      }

      // Sync selections
      await conn.execute("DELETE FROM product_variant_attribute_selections WHERE variant_id = ?", [variantId]);
      for (const [k, val] of Object.entries(attrs)) {
        const attrId = attrIdMap.get(k.toLowerCase());
        const valId = attrId ? valIdMap.get(`${attrId}:${val.toLowerCase()}`) : undefined;
        if (attrId && valId) {
          await conn.execute(
            `INSERT INTO product_variant_attribute_selections (variant_id, attribute_id, value_id) VALUES (?, ?, ?)`,
            [variantId, attrId, valId]
          );
        }
      }
    }

    await conn.commit();
    return ok({ productId, hasVariants, variantCount: variants.length }, "Product variants saved");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin product variants PUT error:", err);
    return serverError("Failed to save product variants");
  } finally {
    conn.release();
  }
}
