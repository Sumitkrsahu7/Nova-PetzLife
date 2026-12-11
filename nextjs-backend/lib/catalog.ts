import { query } from "./db";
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
  variant_name: string;
  attributes_json: string | null;
  price: string | number;
  discounted_price: string | number | null;
  weight_grams: number | null;
  is_active: number;
  available_stock: number | null;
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

export async function hydrateProducts(rows: ProductRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => "?").join(",");

  const [images, variants, inventories, policies, reviewAggs] = await Promise.all([
    query<ImageRow[]>(
      `SELECT id, product_id, image_url, alt_text, display_order, is_primary, view_type
       FROM product_images
       WHERE product_id IN (${placeholders})
       ORDER BY is_primary DESC, display_order ASC, id ASC`,
      ids
    ),
    query<VariantRow[]>(
      `SELECT pv.id, pv.product_id, pv.sku, pv.variant_name, pv.attributes_json,
              pv.price, pv.discounted_price, pv.weight_grams, pv.is_active,
              COALESCE(i.available_stock, 0) AS available_stock
       FROM product_variants pv
       LEFT JOIN inventory i ON i.variant_id = pv.id
       WHERE pv.product_id IN (${placeholders}) AND pv.is_active = 1
       ORDER BY pv.price ASC, pv.id ASC`,
      ids
    ),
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
    const pVariants = variantsByProduct.get(pid) || [];
    const totalStock = stockByProduct.get(pid) ?? 0;
    const policy = policyByProduct.get(pid);
    const reviewAgg = reviewByProduct.get(pid);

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
      petType: p.pet_type,
      lifeStage: p.life_stage,
      productType: p.product_type,
      isActive: Boolean(p.is_active),
      isFeatured: Boolean(p.is_featured),
      isArchived: Boolean(p.is_archived),
      archivedAt: p.archived_at ? new Date(p.archived_at).toISOString() : null,
      archivedBy: p.archived_by || null,
      inStock: totalStock > 0,
      availableStock: totalStock,
      stockQuantity: totalStock,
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
      variants: pVariants.map((v) => ({
        id: Number(v.id),
        sku: v.sku,
        variantName: v.variant_name,
        attributesJson: v.attributes_json,
        price: Number(v.price),
        discountedPrice:
          v.discounted_price !== null ? Number(v.discounted_price) : null,
        weightGrams: v.weight_grams !== null ? Number(v.weight_grams) : null,
        availableStock: Number(v.available_stock || 0),
        stock: Number(v.available_stock || 0),
        isActive: Boolean(v.is_active),
      })),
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
