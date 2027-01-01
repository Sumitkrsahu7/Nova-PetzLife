import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  classifyBatchExpiry,
  computeInventoryStatus,
  toUtcDateOnly,
} from "@/lib/inventory-batches";
import type { RowDataPacket } from "mysql2/promise";

let cachedInvCols: { hasCriticalThreshold: boolean; hasExpiryTracking: boolean } | null = null;

async function getInventoryOptionalColumns() {
  if (cachedInvCols) return cachedInvCols;
  const colRows = await query<RowDataPacket[]>(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'inventory'
       AND COLUMN_NAME IN ('critical_stock_threshold', 'expiry_tracking_enabled')`
  );
  const names = new Set(colRows.map((c) => String(c.COLUMN_NAME)));
  cachedInvCols = {
    hasCriticalThreshold: names.has("critical_stock_threshold"),
    hasExpiryTracking: names.has("expiry_tracking_enabled"),
  };
  return cachedInvCols;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_VIEW",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const todayStr = new Date().toISOString().slice(0, 10);
    const cols = await getInventoryOptionalColumns();
    const critSelect = cols.hasCriticalThreshold
      ? "COALESCE(i.critical_stock_threshold, 2) AS critical_stock_threshold"
      : "2 AS critical_stock_threshold";
    const expirySelect = cols.hasExpiryTracking
      ? "COALESCE(i.expiry_tracking_enabled, 0) AS expiry_tracking_enabled"
      : "0 AS expiry_tracking_enabled";

    const rows = await query<RowDataPacket[]>(
      `SELECT i.id, i.product_id, i.variant_id, i.available_stock, i.reserved_stock,
              i.min_stock_threshold,
              ${critSelect},
              ${expirySelect},
              p.name AS product_name, p.sku, p.pet_type, p.base_price, p.discounted_price,
              p.is_active, COALESCE(p.is_archived, 0) AS is_archived,
              pv.variant_name, pv.sku AS variant_sku, pv.price AS variant_price, pv.discounted_price AS variant_discounted_price,
              b.name AS brand_name,
              c.name AS category_name,
              bs.nearest_expiry_date,
              COALESCE(bs.active_batch_count, 0) AS active_batch_count,
              COALESCE(bs.expired_batch_count, 0) AS expired_batch_count,
              COALESCE(bs.expired_units, 0) AS expired_units
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       LEFT JOIN product_variants pv ON pv.id = i.variant_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN (
         SELECT product_id,
                COALESCE(variant_id, 0) AS variant_key,
                MIN(CASE WHEN is_active = 1 AND quantity > 0 AND expiry_date >= ? THEN expiry_date ELSE NULL END) AS nearest_expiry_date,
                SUM(CASE WHEN is_active = 1 AND quantity > 0 THEN 1 ELSE 0 END) AS active_batch_count,
                SUM(CASE WHEN is_active = 1 AND quantity > 0 AND expiry_date < ? THEN 1 ELSE 0 END) AS expired_batch_count,
                SUM(CASE WHEN is_active = 1 AND quantity > 0 AND expiry_date < ? THEN quantity ELSE 0 END) AS expired_units
         FROM inventory_batches
         GROUP BY product_id, COALESCE(variant_id, 0)
       ) bs ON bs.product_id = i.product_id AND bs.variant_key = COALESCE(i.variant_id, 0)
       WHERE COALESCE(p.is_archived, 0) = 0
       ORDER BY i.available_stock ASC, p.id ASC`,
      [todayStr, todayStr, todayStr]
    );

    return ok(
      rows.map((r) => {
        const avail = Number(r.available_stock || 0);
        const minT = Number(r.min_stock_threshold || 5);
        const critT = Number(r.critical_stock_threshold || 2);
        const stockStatus = computeInventoryStatus(avail, minT, critT);
        const nearestExpiryDate = r.nearest_expiry_date
          ? toUtcDateOnly(r.nearest_expiry_date)
          : null;
        const expiryCls = nearestExpiryDate
          ? classifyBatchExpiry(nearestExpiryDate, todayStr)
          : null;
        const brandName =
          typeof r.brand_name === "string" && r.brand_name.trim()
            ? r.brand_name.trim()
            : "Unassigned";
        const categoryName =
          typeof r.category_name === "string" && r.category_name.trim()
            ? r.category_name.trim()
            : "Unassigned";
        return {
          id: Number(r.id),
          productId: Number(r.product_id),
          variantId: r.variant_id !== null && r.variant_id !== undefined ? Number(r.variant_id) : null,
          variantName: r.variant_name || null,
          productName: r.variant_name ? `${r.product_name} (${r.variant_name})` : r.product_name,
          sku: r.variant_sku || r.sku,
          brandName,
          categoryName,
          petType: r.pet_type || "ALL",
          basePrice: Number(r.variant_price ?? r.base_price ?? 0),
          discountedPrice:
            r.variant_discounted_price !== null && r.variant_discounted_price !== undefined
              ? Number(r.variant_discounted_price)
              : r.discounted_price !== null && r.discounted_price !== undefined
                ? Number(r.discounted_price)
                : null,
          isActive: Boolean(r.is_active),
          isArchived: Boolean(r.is_archived),
          availableStock: avail,
          reservedStock: Number(r.reserved_stock || 0),
          minThreshold: minT,
          criticalThreshold: critT,
          stockStatus,
          isLowStock: avail <= minT,
          expiryTrackingEnabled: Boolean(r.expiry_tracking_enabled),
          nearestExpiryDate,
          daysUntilExpiry: expiryCls ? expiryCls.daysUntilExpiry : null,
          expiryStatus:
            Number(r.expired_batch_count || 0) > 0 && !nearestExpiryDate
              ? "EXPIRED"
              : expiryCls
                ? expiryCls.alertType
                : null,
          activeBatchCount: Number(r.active_batch_count || 0),
          expiredBatchCount: Number(r.expired_batch_count || 0),
          expiredUnits: Number(r.expired_units || 0),
        };
      }),
      "Inventory fetched"
    );
  } catch (err) {
    console.error("Admin inventory GET error:", err);
    return serverError("Failed to fetch inventory");
  }
}
