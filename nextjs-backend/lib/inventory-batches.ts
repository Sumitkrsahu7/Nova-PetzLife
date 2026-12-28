import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";

export type InventoryStockStatus = "IN_STOCK" | "LOW_STOCK" | "CRITICAL" | "OUT_OF_STOCK";

export type ExpiryAlertType =
  | "EXPIRED"
  | "EXPIRY_TODAY"
  | "EXPIRY_7D"
  | "EXPIRY_30D"
  | "EXPIRY_60D"
  | "EXPIRY_90D"
  | "HEALTHY";

export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";

export function computeInventoryStatus(
  availableStock: number,
  minThreshold: number,
  criticalThreshold = 2
): InventoryStockStatus {
  const avail = Math.max(0, Math.floor(Number(availableStock) || 0));
  const minT = Math.max(0, Math.floor(Number(minThreshold) || 0));
  const critT = Math.max(0, Math.min(minT, Math.floor(Number(criticalThreshold) || 0)));

  if (avail <= 0) return "OUT_OF_STOCK";
  if (critT > 0 && avail <= critT) return "CRITICAL";
  if (avail <= minT) return "LOW_STOCK";
  return "IN_STOCK";
}

export function toUtcDateOnly(dateInput: string | Date): string | null {
  if (dateInput instanceof Date) {
    if (Number.isNaN(dateInput.getTime())) return null;
    return dateInput.toISOString().slice(0, 10);
  }
  const s = String(dateInput || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return s;
}

export function diffDaysUtc(targetDateStr: string, baseDateStr: string): number {
  const t = Date.parse(`${targetDateStr}T00:00:00Z`);
  const b = Date.parse(`${baseDateStr}T00:00:00Z`);
  return Math.round((t - b) / 86_400_000);
}

export function validateBatchDates(
  mfgDate?: string | null,
  expiryDate?: string | null
): { ok: true; mfg: string | null; expiry: string } | { ok: false; error: string } {
  const exp = expiryDate ? toUtcDateOnly(expiryDate) : null;
  if (!exp) {
    return { ok: false, error: "Valid expiryDate (YYYY-MM-DD) is required" };
  }
  let mfg: string | null = null;
  if (mfgDate !== undefined && mfgDate !== null && String(mfgDate).trim() !== "") {
    mfg = toUtcDateOnly(mfgDate);
    if (!mfg) {
      return { ok: false, error: "Invalid mfgDate format (expected YYYY-MM-DD)" };
    }
    if (mfg > exp) {
      return { ok: false, error: "Manufacturing date cannot be after expiry date" };
    }
  }
  return { ok: true, mfg, expiry: exp };
}

export function classifyBatchExpiry(
  expiryDateStr: string,
  todayStr: string,
  thresholds: number[] = [90, 60, 30, 7, 0]
): {
  daysUntilExpiry: number;
  isExpired: boolean;
  alertType: ExpiryAlertType;
  thresholdDays: number | null;
  severity: AlertSeverity;
} {
  const days = diffDaysUtc(expiryDateStr, todayStr);
  if (days < 0) {
    return {
      daysUntilExpiry: days,
      isExpired: true,
      alertType: "EXPIRED",
      thresholdDays: -1,
      severity: "CRITICAL",
    };
  }
  if (days === 0 && thresholds.includes(0)) {
    return {
      daysUntilExpiry: 0,
      isExpired: false,
      alertType: "EXPIRY_TODAY",
      thresholdDays: 0,
      severity: "CRITICAL",
    };
  }

  const positiveThresholds = [...thresholds]
    .filter((t) => t > 0)
    .sort((a, b) => a - b);

  for (const t of positiveThresholds) {
    if (days <= t) {
      const alertType: ExpiryAlertType =
        t <= 7
          ? "EXPIRY_7D"
          : t <= 30
            ? "EXPIRY_30D"
            : t <= 60
              ? "EXPIRY_60D"
              : "EXPIRY_90D";
      const severity: AlertSeverity = t <= 7 ? "CRITICAL" : t <= 30 ? "WARNING" : "INFO";
      return {
        daysUntilExpiry: days,
        isExpired: false,
        alertType,
        thresholdDays: t,
        severity,
      };
    }
  }

  return {
    daysUntilExpiry: days,
    isExpired: false,
    alertType: "HEALTHY",
    thresholdDays: null,
    severity: "INFO",
  };
}

/**
 * Reconciles `inventory.available_stock`, `current_stock`, and `reserved_stock`
 * from `inventory_batches` when batches exist or `expiry_tracking_enabled = 1`.
 * Expired batches (`expiry_date < today`) are excluded from `available_stock`.
 */
export async function reconcileInventoryFromBatches(
  conn: PoolConnection,
  productId: number,
  variantId: number | null
): Promise<{ sellableStock: number; totalPhysicalStock: number; reservedStock: number }> {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [batchRows] = await conn.query<
    (RowDataPacket & {
      sellable: number | string | null;
      total_qty: number | string | null;
      reserved_qty: number | string | null;
      batch_count: number | string;
    })[]
  >(
    `SELECT
       COUNT(*) AS batch_count,
       COALESCE(SUM(CASE WHEN is_active = 1 AND expiry_date >= ? THEN quantity ELSE 0 END), 0) AS sellable,
       COALESCE(SUM(CASE WHEN is_active = 1 THEN quantity ELSE 0 END), 0) AS total_qty,
       COALESCE(SUM(CASE WHEN is_active = 1 THEN reserved_quantity ELSE 0 END), 0) AS reserved_qty
     FROM inventory_batches
     WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"}`,
    variantId !== null ? [todayStr, productId, variantId] : [todayStr, productId]
  );

  const b = batchRows[0];
  const batchCount = Number(b?.batch_count || 0);
  const sellable = Math.max(0, Number(b?.sellable || 0));
  const totalQty = Math.max(0, Number(b?.total_qty || 0));
  const reservedQty = Math.max(0, Number(b?.reserved_qty || 0));

  if (batchCount > 0) {
    await conn.execute(
      `UPDATE inventory
       SET available_stock = ?,
           current_stock = ?,
           reserved_stock = ?,
           expiry_tracking_enabled = 1,
           updated_at = NOW()
       WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"}`,
      variantId !== null
        ? [sellable, totalQty + reservedQty, reservedQty, productId, variantId]
        : [sellable, totalQty + reservedQty, reservedQty, productId]
    );
  } else {
    await conn.execute(
      `UPDATE inventory
       SET available_stock = 0,
           current_stock = 0,
           reserved_stock = 0,
           expiry_tracking_enabled = 0,
           updated_at = NOW()
       WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"}
         AND expiry_tracking_enabled = 1`,
      variantId !== null ? [productId, variantId] : [productId]
    );
  }

  return { sellableStock: sellable, totalPhysicalStock: totalQty, reservedStock: reservedQty };
}

/**
 * FEFO (First Expired, First Out) transactional stock reservation.
 * If the product/variant has batches in `inventory_batches`, allocates strictly
 * from active non-expired batches ordered by `expiry_date ASC, id ASC`.
 * Otherwise falls back to atomic `inventory` row reservation.
 */
export interface BatchAllocationSlice {
  batchId: number;
  productId: number;
  variantId: number | null;
  quantity: number;
}

export async function allocateFefoStock(
  conn: PoolConnection,
  params: {
    orderId?: number | null;
    orderItemId?: number | null;
    productId: number;
    variantId: number | null;
    productName: string;
    quantity: number;
  }
): Promise<BatchAllocationSlice[]> {
  const { orderId = null, orderItemId = null, productId, variantId, productName, quantity } = params;
  const todayStr = new Date().toISOString().slice(0, 10);

  const [invRows] = await conn.query<
    (RowDataPacket & { id: number; available_stock: number; expiry_tracking_enabled: number })[]
  >(
    variantId !== null
      ? "SELECT id, available_stock, COALESCE(expiry_tracking_enabled, 0) AS expiry_tracking_enabled FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE"
      : "SELECT id, available_stock, COALESCE(expiry_tracking_enabled, 0) AS expiry_tracking_enabled FROM inventory WHERE product_id = ? AND variant_id IS NULL ORDER BY available_stock DESC LIMIT 1 FOR UPDATE",
    variantId !== null ? [variantId] : [productId]
  );

  const inv = invRows[0];
  if (!inv) {
    throw new Error(`INSUFFICIENT_STOCK:${productName}`);
  }

  const [allBatchCountRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
    `SELECT COUNT(*) AS cnt FROM inventory_batches
     WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"} AND is_active = 1`,
    variantId !== null ? [productId, variantId] : [productId]
  );
  const hasBatches = Number(allBatchCountRows[0]?.cnt || 0) > 0 || Number(inv.expiry_tracking_enabled) === 1;

  if (!hasBatches) {
    const avail = Number(inv.available_stock || 0);
    if (avail < quantity) {
      throw new Error(`INSUFFICIENT_STOCK:${productName}`);
    }
    await conn.execute(
      "UPDATE inventory SET available_stock = available_stock - ?, reserved_stock = reserved_stock + ?, updated_at = NOW() WHERE id = ?",
      [quantity, quantity, inv.id]
    );
    return [];
  }

  // Lock eligible non-expired batches in FEFO order (earliest expiry first)
  const [batches] = await conn.query<
    (RowDataPacket & { id: number; quantity: number; expiry_date: string | Date })[]
  >(
    `SELECT id, quantity, expiry_date
     FROM inventory_batches
     WHERE product_id = ?
       AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"}
       AND is_active = 1
       AND expiry_date >= ?
       AND quantity > 0
     ORDER BY expiry_date ASC, id ASC
     FOR UPDATE`,
    variantId !== null ? [productId, variantId, todayStr] : [productId, todayStr]
  );

  const totalEligible = batches.reduce((s, b) => s + Number(b.quantity || 0), 0);
  if (totalEligible < quantity) {
    throw new Error(`INSUFFICIENT_STOCK:${productName}`);
  }

  const allocations: BatchAllocationSlice[] = [];
  let remaining = quantity;
  for (const b of batches) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(b.quantity));
    if (take <= 0) continue;

    await conn.execute(
      "UPDATE inventory_batches SET quantity = quantity - ?, reserved_quantity = reserved_quantity + ?, updated_at = NOW() WHERE id = ?",
      [take, take, b.id]
    );

    if (orderId && orderId > 0) {
      await conn.execute<ResultSetHeader>(
        `INSERT INTO order_item_batch_allocations
           (order_id, order_item_id, product_id, variant_id, batch_id, quantity, restored_quantity, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NOW())`,
        [orderId, orderItemId, productId, variantId, b.id, take]
      );
    }

    allocations.push({
      batchId: Number(b.id),
      productId,
      variantId,
      quantity: take,
    });
    remaining -= take;
  }

  await reconcileInventoryFromBatches(conn, productId, variantId);
  return allocations;
}

/**
 * Restores reserved/allocated stock on order cancellation.
 * Batch-allocated items return to their exact originating batches; expired
 * batches are NOT added back to sellable `available_stock`.
 */
export async function releaseOrderStockWithFefo(
  conn: PoolConnection,
  orderId: number
): Promise<void> {
  const [allocs] = await conn.query<
    (RowDataPacket & {
      id: number;
      batch_id: number;
      product_id: number;
      variant_id: number | null;
      quantity: number;
      restored_quantity: number;
    })[]
  >(
    `SELECT id, batch_id, product_id, variant_id, quantity, restored_quantity
     FROM order_item_batch_allocations
     WHERE order_id = ? AND restored_quantity < quantity
     FOR UPDATE`,
    [orderId]
  );

  if (allocs.length > 0) {
    const touchedKeys = new Map<string, { productId: number; variantId: number | null }>();
    for (const a of allocs) {
      const toRestore = Number(a.quantity) - Number(a.restored_quantity);
      if (toRestore <= 0) continue;
      await conn.execute(
        `UPDATE inventory_batches
         SET quantity = quantity + ?,
             reserved_quantity = GREATEST(0, reserved_quantity - ?),
             updated_at = NOW()
         WHERE id = ?`,
        [toRestore, toRestore, a.batch_id]
      );
      await conn.execute(
        "UPDATE order_item_batch_allocations SET restored_quantity = quantity WHERE id = ?",
        [a.id]
      );
      const vid = a.variant_id !== null && a.variant_id !== undefined ? Number(a.variant_id) : null;
      touchedKeys.set(`${a.product_id}:${vid ?? "base"}`, {
        productId: Number(a.product_id),
        variantId: vid,
      });
    }
    for (const key of touchedKeys.values()) {
      await reconcileInventoryFromBatches(conn, key.productId, key.variantId);
    }
  }

  // Also handle any legacy/non-batch order items that were reserved directly on `inventory`
  const [allOrderAllocs] = await conn.query<
    (RowDataPacket & { product_id: number; variant_id: number | null })[]
  >(
    "SELECT DISTINCT product_id, variant_id FROM order_item_batch_allocations WHERE order_id = ?",
    [orderId]
  );

  const allocatedBatchProducts = new Set(
    allOrderAllocs.map((a) => `${a.product_id}:${a.variant_id ?? "base"}`)
  );

  const [items] = await conn.query<RowDataPacket[]>(
    "SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?",
    [orderId]
  );
  for (const it of items) {
    const vid = it.variant_id !== null && it.variant_id !== undefined ? Number(it.variant_id) : null;
    if (allocatedBatchProducts.has(`${it.product_id}:${vid ?? "base"}`)) {
      continue;
    }
    if (vid !== null) {
      await conn.execute(
        "UPDATE inventory SET available_stock = available_stock + ?, reserved_stock = GREATEST(0, COALESCE(reserved_stock, 0) - ?) WHERE variant_id = ? LIMIT 1",
        [it.quantity, it.quantity, vid]
      );
    } else {
      await conn.execute(
        "UPDATE inventory SET available_stock = available_stock + ?, reserved_stock = GREATEST(0, COALESCE(reserved_stock, 0) - ?) WHERE product_id = ? AND variant_id IS NULL LIMIT 1",
        [it.quantity, it.quantity, it.product_id]
      );
    }
  }
}

/**
 * Consumes reserved stock when an order is delivered.
 * For batch-allocated items, decrements `inventory_batches.reserved_quantity`
 * and marks allocations as finalized so repeated transitions are idempotent.
 */
export async function consumeOrderBatchReservations(
  conn: PoolConnection,
  orderId: number
): Promise<void> {
  const [allocs] = await conn.query<
    (RowDataPacket & {
      id: number;
      batch_id: number;
      product_id: number;
      variant_id: number | null;
      quantity: number;
      restored_quantity: number;
    })[]
  >(
    `SELECT id, batch_id, product_id, variant_id, quantity, restored_quantity
     FROM order_item_batch_allocations
     WHERE order_id = ? AND restored_quantity < quantity
     FOR UPDATE`,
    [orderId]
  );

  if (allocs.length > 0) {
    const touchedKeys = new Map<string, { productId: number; variantId: number | null }>();
    for (const a of allocs) {
      const toConsume = Number(a.quantity) - Number(a.restored_quantity);
      if (toConsume <= 0) continue;
      await conn.execute(
        `UPDATE inventory_batches
         SET reserved_quantity = GREATEST(0, reserved_quantity - ?),
             updated_at = NOW()
         WHERE id = ?`,
        [toConsume, a.batch_id]
      );
      await conn.execute(
        "UPDATE order_item_batch_allocations SET restored_quantity = quantity WHERE id = ?",
        [a.id]
      );
      const vid = a.variant_id !== null && a.variant_id !== undefined ? Number(a.variant_id) : null;
      touchedKeys.set(`${a.product_id}:${vid ?? "base"}`, {
        productId: Number(a.product_id),
        variantId: vid,
      });
    }
    for (const key of touchedKeys.values()) {
      await reconcileInventoryFromBatches(conn, key.productId, key.variantId);
    }
  }

  const [allOrderAllocs] = await conn.query<
    (RowDataPacket & { product_id: number; variant_id: number | null })[]
  >(
    "SELECT DISTINCT product_id, variant_id FROM order_item_batch_allocations WHERE order_id = ?",
    [orderId]
  );

  const allocatedBatchProducts = new Set(
    allOrderAllocs.map((a) => `${a.product_id}:${a.variant_id ?? "base"}`)
  );

  const [items] = await conn.query<RowDataPacket[]>(
    "SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?",
    [orderId]
  );
  for (const it of items) {
    const vid = it.variant_id !== null && it.variant_id !== undefined ? Number(it.variant_id) : null;
    if (allocatedBatchProducts.has(`${it.product_id}:${vid ?? "base"}`)) {
      continue;
    }
    if (vid !== null) {
      await conn.execute(
        "UPDATE inventory SET current_stock = GREATEST(0, COALESCE(current_stock, available_stock) - ?), reserved_stock = GREATEST(0, COALESCE(reserved_stock, 0) - ?) WHERE variant_id = ? LIMIT 1",
        [it.quantity, it.quantity, vid]
      );
    } else {
      await conn.execute(
        "UPDATE inventory SET current_stock = GREATEST(0, COALESCE(current_stock, available_stock) - ?), reserved_stock = GREATEST(0, COALESCE(reserved_stock, 0) - ?) WHERE product_id = ? AND variant_id IS NULL LIMIT 1",
        [it.quantity, it.quantity, it.product_id]
      );
    }
  }
}
