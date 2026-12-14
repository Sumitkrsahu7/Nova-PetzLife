import { DbConnectionLike } from "./monge-importer";

export interface RollbackOptions {
  importBatchId: string;
  dryRun?: boolean;
  purgeStaging?: boolean;
  lockTimeoutSeconds?: number;
}

export interface RetainedRecord {
  entity: "PRODUCT" | "VARIANT";
  id: number;
  reason: string;
}

export interface RollbackResult {
  importBatchId: string;
  dryRun: boolean;
  matchedVariants: number;
  matchedProducts: number;
  deletedVariants: number;
  deletedProducts: number;
  deletedInventoryRows: number;
  retainedVariants: RetainedRecord[];
  retainedProducts: RetainedRecord[];
}

const ROLLBACK_LOCK_NAME = "nova_petzlife_catalog_import";

export async function rollbackCatalogBatch(
  conn: DbConnectionLike,
  options: RollbackOptions
): Promise<RollbackResult> {
  const importBatchId = (options.importBatchId || "").trim();
  if (!importBatchId) {
    throw new Error("Explicit importBatchId is required for batch rollback");
  }

  const dryRun = options.dryRun !== false;
  const purgeStaging = Boolean(options.purgeStaging);
  const lockTimeout = options.lockTimeoutSeconds ?? 5;

  const [lockRows] = await conn.query<{ acquired: number | null }>(
    "SELECT GET_LOCK(?, ?) AS acquired",
    [ROLLBACK_LOCK_NAME, lockTimeout]
  );
  if (Number(lockRows[0]?.acquired || 0) !== 1) {
    throw new Error("CONCURRENT_IMPORT_IN_PROGRESS");
  }

  try {
    await conn.beginTransaction();

    // Only select rows explicitly tagged with import_batch_id (NEVER NULL batch IDs)
    const [batchVariants] = await conn.query<{ id: number; product_id: number }>(
      `SELECT id, product_id FROM product_variants
       WHERE import_batch_id IS NOT NULL AND import_batch_id = ?`,
      [importBatchId]
    );
    const [batchProducts] = await conn.query<{ id: number }>(
      `SELECT id FROM products
       WHERE import_batch_id IS NOT NULL AND import_batch_id = ?`,
      [importBatchId]
    );

    const retainedVariants: RetainedRecord[] = [];
    const deletableVariantIds: number[] = [];

    for (const v of batchVariants) {
      const [orderRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM order_items WHERE variant_id = ?",
        [v.id]
      );
      if (Number(orderRefs[0]?.cnt || 0) > 0) {
        retainedVariants.push({
          entity: "VARIANT",
          id: Number(v.id),
          reason: "REFERENCED_BY_ORDER_OR_INVOICE",
        });
        continue;
      }

      const [cartRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM cart_items WHERE variant_id = ?",
        [v.id]
      );
      if (Number(cartRefs[0]?.cnt || 0) > 0) {
        retainedVariants.push({
          entity: "VARIANT",
          id: Number(v.id),
          reason: "REFERENCED_BY_CART",
        });
        continue;
      }

      const [invRefs] = await conn.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM inventory
         WHERE variant_id = ? AND (COALESCE(current_stock, 0) > 0 OR COALESCE(reserved_stock, 0) > 0)`,
        [v.id]
      );
      if (Number(invRefs[0]?.cnt || 0) > 0) {
        retainedVariants.push({
          entity: "VARIANT",
          id: Number(v.id),
          reason: "NON_ZERO_INVENTORY",
        });
        continue;
      }

      const [itxnRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM inventory_transactions WHERE variant_id = ?",
        [v.id]
      );
      if (Number(itxnRefs[0]?.cnt || 0) > 0) {
        retainedVariants.push({
          entity: "VARIANT",
          id: Number(v.id),
          reason: "REFERENCED_BY_INVENTORY_HISTORY",
        });
        continue;
      }

      const [batchRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM inventory_batches WHERE variant_id = ?",
        [v.id]
      );
      if (Number(batchRefs[0]?.cnt || 0) > 0) {
        retainedVariants.push({
          entity: "VARIANT",
          id: Number(v.id),
          reason: "REFERENCED_BY_INVENTORY_BATCH",
        });
        continue;
      }

      deletableVariantIds.push(Number(v.id));
    }

    const retainedVariantProductIds = new Set<number>();
    for (const rv of retainedVariants) {
      const match = batchVariants.find((bv) => Number(bv.id) === rv.id);
      if (match) retainedVariantProductIds.add(Number(match.product_id));
    }

    const retainedProducts: RetainedRecord[] = [];
    const deletableProductIds: number[] = [];

    for (const p of batchProducts) {
      const pid = Number(p.id);
      if (retainedVariantProductIds.has(pid)) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "HAS_RETAINED_VARIANTS",
        });
        continue;
      }

      const [orderRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM order_items WHERE product_id = ?",
        [pid]
      );
      if (Number(orderRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "REFERENCED_BY_ORDER_OR_INVOICE",
        });
        continue;
      }

      const [cartRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM cart_items WHERE product_id = ?",
        [pid]
      );
      if (Number(cartRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "REFERENCED_BY_CART",
        });
        continue;
      }

      const [invRefs] = await conn.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM inventory
         WHERE product_id = ? AND (COALESCE(current_stock, 0) > 0 OR COALESCE(reserved_stock, 0) > 0)`,
        [pid]
      );
      if (Number(invRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "NON_ZERO_INVENTORY",
        });
        continue;
      }

      const [itxnRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM inventory_transactions WHERE product_id = ?",
        [pid]
      );
      if (Number(itxnRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "REFERENCED_BY_INVENTORY_HISTORY",
        });
        continue;
      }

      const [batchRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM inventory_batches WHERE product_id = ?",
        [pid]
      );
      if (Number(batchRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "REFERENCED_BY_INVENTORY_BATCH",
        });
        continue;
      }

      const [reviewRefs] = await conn.query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM reviews WHERE product_id = ?",
        [pid]
      );
      if (Number(reviewRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "REFERENCED_BY_REVIEWS",
        });
        continue;
      }

      // Also check if any non-batch variant exists under this product
      const [otherVarRefs] = await conn.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM product_variants
         WHERE product_id = ? AND (import_batch_id IS NULL OR import_batch_id <> ?)`,
        [pid, importBatchId]
      );
      if (Number(otherVarRefs[0]?.cnt || 0) > 0) {
        retainedProducts.push({
          entity: "PRODUCT",
          id: pid,
          reason: "HAS_NON_BATCH_VARIANTS",
        });
        continue;
      }

      deletableProductIds.push(pid);
    }

    if (dryRun) {
      await conn.rollback();
      return {
        importBatchId,
        dryRun: true,
        matchedVariants: batchVariants.length,
        matchedProducts: batchProducts.length,
        deletedVariants: deletableVariantIds.length,
        deletedProducts: deletableProductIds.length,
        deletedInventoryRows: 0,
        retainedVariants,
        retainedProducts,
      };
    }

    let deletedInventoryRows = 0;
    let deletedVariants = 0;
    let deletedProducts = 0;

    // 1. Delete zero-stock inventory rows for deletable variants/products
    if (deletableVariantIds.length > 0) {
      const ph = deletableVariantIds.map(() => "?").join(",");
      const [invRes] = await conn.execute(
        `DELETE FROM inventory WHERE variant_id IN (${ph}) AND COALESCE(current_stock, 0) = 0 AND COALESCE(reserved_stock, 0) = 0`,
        deletableVariantIds
      );
      deletedInventoryRows += invRes.affectedRows;

      const [varRes] = await conn.execute(
        `DELETE FROM product_variants WHERE id IN (${ph}) AND import_batch_id = ?`,
        [...deletableVariantIds, importBatchId]
      );
      deletedVariants = varRes.affectedRows;
    }

    if (deletableProductIds.length > 0) {
      const ph = deletableProductIds.map(() => "?").join(",");
      const [invRes] = await conn.execute(
        `DELETE FROM inventory WHERE product_id IN (${ph}) AND COALESCE(current_stock, 0) = 0 AND COALESCE(reserved_stock, 0) = 0`,
        deletableProductIds
      );
      deletedInventoryRows += invRes.affectedRows;

      const [prodRes] = await conn.execute(
        `DELETE FROM products WHERE id IN (${ph}) AND import_batch_id = ?`,
        [...deletableProductIds, importBatchId]
      );
      deletedProducts = prodRes.affectedRows;
    }

    if (purgeStaging) {
      await conn.execute(
        "DELETE FROM catalog_import_staging WHERE import_batch_id = ?",
        [importBatchId]
      );
    } else {
      await conn.execute(
        "UPDATE catalog_import_staging SET rolled_back_at = NOW() WHERE import_batch_id = ? AND rolled_back_at IS NULL",
        [importBatchId]
      );
    }

    await conn.commit();
    return {
      importBatchId,
      dryRun: false,
      matchedVariants: batchVariants.length,
      matchedProducts: batchProducts.length,
      deletedVariants,
      deletedProducts,
      deletedInventoryRows,
      retainedVariants,
      retainedProducts,
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn
      .query("SELECT RELEASE_LOCK(?)", [ROLLBACK_LOCK_NAME])
      .catch(() => {});
  }
}
