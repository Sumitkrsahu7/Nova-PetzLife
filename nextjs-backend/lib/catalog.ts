import { query } from "./db";
import { buildCombinationKey, computeDiscountPercent, parseAttributesJson } from "./variants";
import type { RowDataPacket } from "mysql2/promise";

export interface ProductRow extends RowDataPacket {
  id: number;
  brand_id: number | null;
  brand_name: string | null;
  brand_slug: string | null;
  category_id: number | null;
  category_name: string | null;
  category_slug: string | null;
  name: string;
  slug: string;
  description: string | null;
  sku: string;
  barcode: string | null;
  base_price: string | number;
  discounted_price: string | number | null;
  pet_type: string | null;
  life_stage: string | null;
  product_type: string | null;
  is_active: number;
  is_featured: number;
  is_archived?: number | null;
  archived_at?: Date | string | null;
  archived_by?: string | null;
  created_at: Date;
  updated_at: Date;
}

interface ImageRow extends RowDataPacket {
  id: number;
  product_id: number;
  image_url: string;
  alt_text: string | null;
  display_order: number;
  is_primary: number;
  view_type: string | null;
}

interface VariantRow extends RowDataPacket {
  id: number;
  product_id: number;
  sku: string;
  barcode?: string | null;
  variant_name: string;
  attributes_json: string | null;
  combination_key?: string | null;
  price: string | number;
  mrp?: string | number | null;
  discounted_price: string | number | null;
  weight_grams: number | null;
  image_url?: string | null;
  is_active: number;
  sort_order?: number;
  available_stock: number | null;
}

interface VariantAttrRow extends RowDataPacket {
  product_id: number;
  attribute_id: number;
  attribute_name: string;
  attr_order: number;
  value_label: string | null;
  val_order: number | null;
}

interface InventoryRow extends RowDataPacket {
  product_id: number;
  variant_id: number | null;
  available_stock: number;
  current_stock: number;
}

interface ReturnPolicyRow extends RowDataPacket {
  product_id: number | null;
  category_id: number | null;
  return_allowed: number;
  return_window_days: number;
  original_packaging_required: number;
  refund_allowed: number;
  refund_method: string | null;
}

interface ReviewAggRow extends RowDataPacket {
  product_id: number;
  avg_rating: string | number;
  review_count: number;
}

export async function hydrateProducts(
  rows: ProductRow[],
  options: { includeExactStock?: boolean } = {}
) {
  const includeExactStock = Boolean(options.includeExactStock);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => "?").join(",");

  const [images, variants, attrRows, inventories, policies, reviewAggs] = await Promise.all([
    query<ImageRow[]>(
      `SELECT id, product_id, image_url, alt_text, display_order, is_primary, view_type
       FROM product_images
       WHERE product_id IN (${placeholders})
       ORDER BY is_primary DESC, display_order ASC, id ASC`,
      ids
    ),
    query<VariantRow[]>(
      `SELECT pv.*, COALESCE(i.available_stock, 0) AS available_stock
       FROM product_variants pv
       LEFT JOIN inventory i ON i.variant_id = pv.id
       WHERE pv.product_id IN (${placeholders}) AND pv.is_active = 1
       ORDER BY pv.price ASC, pv.id ASC`,
      ids
    ),
    query<VariantAttrRow[]>(
      `SELECT pva.product_id, pva.id AS attribute_id, pva.name AS attribute_name,
              pva.display_order AS attr_order, pvav.value_label, pvav.display_order AS val_order
       FROM product_variant_attributes pva
       LEFT JOIN product_variant_attribute_values pvav ON pvav.attribute_id = pva.id
       WHERE pva.product_id IN (${placeholders})
       ORDER BY pva.display_order ASC, pva.id ASC, pvav.display_order ASC, pvav.id ASC`,
      ids
    ).catch(() => [] as VariantAttrRow[]),
    query<InventoryRow[]>(
      `SELECT product_id, variant_id, available_stock, current_stock
       FROM inventory
       WHERE product_id IN (${placeholders})`,
      ids
    ),
    query<ReturnPolicyRow[]>(
      `SELECT product_id, category_id, return_allowed, return_window_days,
              original_packaging_required, refund_allowed, refund_method
       FROM product_return_policies
       WHERE product_id IN (${placeholders})`,
      ids
    ),
    query<ReviewAggRow[]>(
      `SELECT product_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
       FROM reviews
       WHERE product_id IN (${placeholders}) AND status = 'APPROVED'
       GROUP BY product_id`,
      ids
    ),
  ]);

  const imagesByProduct = new Map<number, ImageRow[]>();
  for (const img of images) {
    const list = imagesByProduct.get(Number(img.product_id)) || [];
    list.push(img);
    imagesByProduct.set(Number(img.product_id), list);
  }

  const variantsByProduct = new Map<number, VariantRow[]>();
  for (const v of variants) {
    const list = variantsByProduct.get(Number(v.product_id)) || [];
    list.push(v);
    variantsByProduct.set(Number(v.product_id), list);
  }

  const attrsByProduct = new Map<number, Array<{ name: string; values: string[] }>>();
  for (const row of attrRows) {
    const pid = Number(row.product_id);
    const list = attrsByProduct.get(pid) || [];
    let attr = list.find((a) => a.name === row.attribute_name);
    if (!attr) {
      attr = { name: row.attribute_name, values: [] };
      list.push(attr);
      attrsByProduct.set(pid, list);
    }
    if (row.value_label && !attr.values.includes(row.value_label)) {
      attr.values.push(row.value_label);
    }
  }

  const stockByProduct = new Map<number, number>();
  for (const inv of inventories) {
    const pid = Number(inv.product_id);
    stockByProduct.set(
      pid,
      (stockByProduct.get(pid) || 0) + Number(inv.available_stock || 0)
    );
  }

  const policyByProduct = new Map<number, ReturnPolicyRow>();
  for (const p of policies) {
    if (p.product_id) {
      policyByProduct.set(Number(p.product_id), p);
    }
  }

  const reviewByProduct = new Map<number, { avg: number; count: number }>();
  for (const rv of reviewAggs) {
    reviewByProduct.set(Number(rv.product_id), {
      avg: Number(rv.avg_rating || 0),
      count: Number(rv.review_count || 0),
    });
  }

  return rows.map((p) => {
    const pid = Number(p.id);
    const pImages = imagesByProduct.get(pid) || [];
    const pVariants = (variantsByProduct.get(pid) || []).sort(
      (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || Number(a.price) - Number(b.price) || Number(a.id) - Number(b.id)
    );
    const totalStock = stockByProduct.get(pid) ?? 0;
    const policy = policyByProduct.get(pid);
    const reviewAgg = reviewByProduct.get(pid);

    const mappedVariants = pVariants.map((v) => {
      const rawPrice = Number(v.price);
      const rawDiscounted = v.discounted_price !== null ? Number(v.discounted_price) : null;
      const rawMrp = v.mrp !== undefined && v.mrp !== null ? Number(v.mrp) : null;
      const sellingPrice =
        rawDiscounted !== null && rawDiscounted > 0 && rawDiscounted < rawPrice
          ? rawDiscounted
          : rawPrice;
      const mrp =
        rawMrp !== null && rawMrp >= sellingPrice
          ? rawMrp
          : Math.max(rawPrice, sellingPrice);
      const attrs = parseAttributesJson(v.attributes_json);

      return {
        id: Number(v.id),
        sku: v.sku,
        barcode: v.barcode || null,
        variantName: v.variant_name,
        attributes: attrs,
        attributesJson: v.attributes_json,
        combinationKey: v.combination_key || buildCombinationKey(attrs),
        price: mrp,
        mrp,
        sellingPrice,
        discountedPrice: sellingPrice < mrp ? sellingPrice : rawDiscounted,
        discountPercent: computeDiscountPercent(sellingPrice, mrp),
        weightGrams: v.weight_grams !== null ? Number(v.weight_grams) : null,
        imageUrl: v.image_url || null,
        inStock: Number(v.available_stock || 0) > 0,
        lowStock: Number(v.available_stock || 0) > 0 && Number(v.available_stock || 0) <= 5,
        ...(includeExactStock
          ? {
              availableStock: Number(v.available_stock || 0),
              stock: Number(v.available_stock || 0),
            }
          : {}),
        sortOrder: Number(v.sort_order ?? 0),
        isActive: Boolean(v.is_active),
      };
    });

    // Derive attribute definitions from normalized table or fallback to attributes_json keys
    let variantAttributes = attrsByProduct.get(pid) || [];
    if (variantAttributes.length === 0 && mappedVariants.length > 0) {
      const derived = new Map<string, string[]>();
      for (const mv of mappedVariants) {
        for (const [k, val] of Object.entries(mv.attributes)) {
          const vals = derived.get(k) || [];
          if (!vals.includes(val)) vals.push(val);
          derived.set(k, vals);
        }
      }
      variantAttributes = Array.from(derived.entries()).map(([name, values]) => ({ name, values }));
    }

    const activeSellingPrices = mappedVariants.map((mv) => mv.sellingPrice);
    const startingPrice =
      activeSellingPrices.length > 0
        ? Math.min(...activeSellingPrices)
        : Number(p.discounted_price ?? p.base_price);

    return {
      id: pid,
      name: p.name,
      slug: p.slug,
      description: p.description,
      sku: p.sku,
      barcode: p.barcode,
      basePrice: Number(p.base_price),
      discountedPrice:
        p.discounted_price !== null ? Number(p.discounted_price) : null,
      startingPrice,
      hasVariants: Boolean((p as Record<string, unknown>).has_variants || mappedVariants.length > 0),
      variantAttributes,
      petType: p.pet_type,
      lifeStage: p.life_stage,
      productType: p.product_type,
      isActive: Boolean(p.is_active),
      isFeatured: Boolean(p.is_featured),
      isArchived: Boolean(p.is_archived),
      archivedAt: p.archived_at ? new Date(p.archived_at).toISOString() : null,
      archivedBy: p.archived_by || null,
      inStock: totalStock > 0,
      lowStock: totalStock > 0 && totalStock <= 5,
      ...(includeExactStock
        ? {
            availableStock: totalStock,
            stockQuantity: totalStock,
          }
        : {}),
      averageRating: reviewAgg ? reviewAgg.avg : 0,
      reviewCount: reviewAgg ? reviewAgg.count : 0,
      brandName: p.brand_name || null,
      brandSlug: p.brand_slug || null,
      categoryName: p.category_name || null,
      categorySlug: p.category_slug || null,
      brand: p.brand_id
        ? { id: Number(p.brand_id), name: p.brand_name, slug: p.brand_slug }
        : null,
      category: p.category_id
        ? {
            id: Number(p.category_id),
            name: p.category_name,
            slug: p.category_slug,
          }
        : null,
      primaryImageUrl: pImages[0]?.image_url || null,
      images: pImages.map((img) => ({
        id: Number(img.id),
        imageUrl: img.image_url,
        altText: img.alt_text,
        displayOrder: Number(img.display_order),
        isPrimary: Boolean(img.is_primary),
        viewType: img.view_type,
      })),
      variants: mappedVariants,
      returnPolicy: policy
        ? {
            returnAllowed: Boolean(policy.return_allowed),
            returnWindowDays: Number(policy.return_window_days),
            originalPackagingRequired: Boolean(
              policy.original_packaging_required
            ),
            refundAllowed: Boolean(policy.refund_allowed),
            refundMethod: policy.refund_method,
          }
        : null,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    };
  });
}
