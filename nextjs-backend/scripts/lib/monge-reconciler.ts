import { CatalogImportPreview, normalizeProductBaseName } from "./monge-catalog";
import { DbConnectionLike } from "./monge-importer";

export interface ExistingProductRow {
  id: number;
  name: string;
  sku: string;
  base_price: number | string;
  mrp?: number | string | null;
  purchase_cost?: number | string | null;
  import_batch_id?: string | null;
  product_group_key?: string | null;
  source_sheet?: string | null;
  source_row?: number | null;
}

export interface ExistingVariantRow {
  id: number;
  product_id: number;
  variant_name: string;
  sku: string;
  price: number | string;
  mrp?: number | string | null;
  import_batch_id?: string | null;
  source_sheet?: string | null;
  source_row?: number | null;
}

export interface ReconciliationReport {
  databaseName: string;
  existingCorrectToRetain: Array<{ productId: number; variantId?: number; name: string; matchedBy: string }>;
  incorrectRequiringUpdate: Array<{ productId: number; variantId?: number; name: string; reason: string }>;
  duplicatesDetected: Array<{ productId: number; name: string; reason: string }>;
  missingToCreate: {
    totalRows: number;
    structurallyValidRows: number;
    flaggedPendingOwnerRows: number;
  };
  conflictsRequiringOwner: number;
  unrelatedTestDataProducts: Array<{ productId: number; sku: string; name: string }>;
}

export interface CleanupDryRunReport {
  databaseName: string;
  preservedSystemTables: string[];
  preservedCatalogProductIds: number[];
  proposedDeletions: Record<string, number>;
}

export interface CleanupExecutionResult extends CleanupDryRunReport {
  dryRun: boolean;
  deletedCounts: Record<string, number>;
}

async function hasColumn(
  conn: DbConnectionLike,
  dbName: string,
  table: string,
  column: string
): Promise<boolean> {
  const [rows] = await conn.query<{ cnt: number }>(
    `SELECT COUNT(1) AS cnt FROM information_schema.columns
     WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
    [dbName, table, column]
  );
  return Number(rows[0]?.cnt || 0) > 0;
}

export async function reconcileExistingCatalog(
  conn: DbConnectionLike,
  preview: CatalogImportPreview
): Promise<ReconciliationReport> {
  const [dbRows] = await conn.query<{ db: string }>("SELECT DATABASE() AS db");
  const dbName = String(dbRows[0]?.db || "");

  const hasV17Prod = await hasColumn(conn, dbName, "products", "product_group_key");
  const hasV17Var = await hasColumn(conn, dbName, "product_variants", "source_sheet");

  const [products] = await conn.query<ExistingProductRow>(
    hasV17Prod
      ? "SELECT id, name, sku, base_price, mrp, purchase_cost, import_batch_id, product_group_key, source_sheet, source_row FROM products ORDER BY id"
      : "SELECT id, name, sku, base_price FROM products ORDER BY id"
  );
  const [variants] = await conn.query<ExistingVariantRow>(
    hasV17Var
      ? "SELECT id, product_id, variant_name, sku, price, mrp, import_batch_id, source_sheet, source_row FROM product_variants ORDER BY id"
      : "SELECT id, product_id, variant_name, sku, price FROM product_variants ORDER BY id"
  );

  const groupKeys = new Set(preview.productGroups.map((g) => g.productKey));
  const seenGroupKeys = new Map<string, number>();

  const existingCorrectToRetain: ReconciliationReport["existingCorrectToRetain"] = [];
  const incorrectRequiringUpdate: ReconciliationReport["incorrectRequiringUpdate"] = [];
  const duplicatesDetected: ReconciliationReport["duplicatesDetected"] = [];
  const unrelatedTestDataProducts: ReconciliationReport["unrelatedTestDataProducts"] = [];

  for (const p of products) {
    const normName = normalizeProductBaseName(p.name);
    const pGroupKey = p.product_group_key || (groupKeys.has(normName) ? normName : null);

    if (!pGroupKey || !groupKeys.has(pGroupKey)) {
      unrelatedTestDataProducts.push({
        productId: Number(p.id),
        sku: p.sku,
        name: p.name,
      });
      continue;
    }

    const firstId = seenGroupKeys.get(pGroupKey);
    if (firstId !== undefined) {
      duplicatesDetected.push({
        productId: Number(p.id),
        name: p.name,
        reason: `Duplicate parent product for group "${pGroupKey}" (canonical id=${firstId})`,
      });
      continue;
    }
    seenGroupKeys.set(pGroupKey, Number(p.id));

    const pVars = variants.filter((v) => Number(v.product_id) === Number(p.id));
    if (pVars.length === 0) {
      incorrectRequiringUpdate.push({
        productId: Number(p.id),
        name: p.name,
        reason: "Parent product matches workbook group but has 0 variants",
      });
    } else {
      for (const v of pVars) {
        const matchedRow = preview.rows.find(
          (r) =>
            (v.source_sheet && v.source_row && r.sourceSheet === v.source_sheet && r.sourceRow === Number(v.source_row)) ||
            (normalizeProductBaseName(r.resolvedProductName) === pGroupKey &&
              r.normalizedPackSize === v.variant_name)
        );
        if (!matchedRow) {
          incorrectRequiringUpdate.push({
            productId: Number(p.id),
            variantId: Number(v.id),
            name: `${p.name} (${v.variant_name})`,
            reason: "Variant does not match any pack size in workbook",
          });
        } else if (
          matchedRow.mrp !== null &&
          v.mrp !== undefined &&
          v.mrp !== null &&
          Number(v.mrp) !== Number(matchedRow.mrp)
        ) {
          incorrectRequiringUpdate.push({
            productId: Number(p.id),
            variantId: Number(v.id),
            name: `${p.name} (${v.variant_name})`,
            reason: `Variant MRP (${v.mrp}) differs from workbook MRP (${matchedRow.mrp})`,
          });
        } else {
          existingCorrectToRetain.push({
            productId: Number(p.id),
            variantId: Number(v.id),
            name: `${p.name} (${v.variant_name})`,
            matchedBy:
              v.source_sheet && v.source_row
                ? `${v.source_sheet}:R${v.source_row}`
                : "product_group_key+pack",
          });
        }
      }
    }
  }

  const matchedSourceKeys = new Set(
    variants
      .filter((v) => v.source_sheet && v.source_row)
      .map((v) => `${v.source_sheet}:${v.source_row}`)
  );

  const missingRows = preview.rows.filter(
    (r) => !matchedSourceKeys.has(`${r.sourceSheet}:${r.sourceRow}`)
  );

  return {
    databaseName: dbName,
    existingCorrectToRetain,
    incorrectRequiringUpdate,
    duplicatesDetected,
    missingToCreate: {
      totalRows: missingRows.length,
      structurallyValidRows: missingRows.filter(
        (r) => r.importStatus === "STRUCTURALLY_VALID"
      ).length,
      flaggedPendingOwnerRows: missingRows.filter(
        (r) => r.importStatus !== "STRUCTURALLY_VALID"
      ).length,
    },
    conflictsRequiringOwner: preview.crossSheetConflicts.length,
    unrelatedTestDataProducts,
  };
}

export async function buildLocalTestCleanupDryRun(
  conn: DbConnectionLike,
  preview: CatalogImportPreview
): Promise<CleanupDryRunReport> {
  const recon = await reconcileExistingCatalog(conn, preview);
  const preserveIds = new Set<number>([
    ...recon.existingCorrectToRetain.map((x) => x.productId),
    ...recon.incorrectRequiringUpdate.map((x) => x.productId),
  ]);
  const unrelatedProdIds = recon.unrelatedTestDataProducts.map((x) => x.productId);

  const countTable = async (sql: string, params: unknown[] = []): Promise<number> => {
    const [r] = await conn.query<{ cnt: number }>(sql, params);
    return Number(r[0]?.cnt || 0);
  };

  const unrelatedFilter =
    unrelatedProdIds.length > 0
      ? `product_id IN (${unrelatedProdIds.map(() => "?").join(",")})`
      : "1=0";

  const proposedDeletions: Record<string, number> = {
    refunds: await countTable("SELECT COUNT(1) AS cnt FROM refunds"),
    return_requests: await countTable("SELECT COUNT(1) AS cnt FROM return_requests"),
    payments: await countTable("SELECT COUNT(1) AS cnt FROM payments"),
    invoices: await countTable("SELECT COUNT(1) AS cnt FROM invoices"),
    order_items: await countTable("SELECT COUNT(1) AS cnt FROM order_items"),
    orders: await countTable("SELECT COUNT(1) AS cnt FROM orders"),
    cart_items: await countTable("SELECT COUNT(1) AS cnt FROM cart_items"),
    carts: await countTable("SELECT COUNT(1) AS cnt FROM carts"),
    reviews: await countTable("SELECT COUNT(1) AS cnt FROM reviews"),
    notifications: await countTable("SELECT COUNT(1) AS cnt FROM notifications"),
    support_tickets: await countTable("SELECT COUNT(1) AS cnt FROM support_tickets"),
    pet_profiles: await countTable("SELECT COUNT(1) AS cnt FROM pet_profiles"),
    customer_addresses: await countTable("SELECT COUNT(1) AS cnt FROM customer_addresses"),
    customers: await countTable("SELECT COUNT(1) AS cnt FROM customers"),
    coupons: await countTable("SELECT COUNT(1) AS cnt FROM coupons"),
    inventory_transactions_unrelated: await countTable(
      `SELECT COUNT(1) AS cnt FROM inventory_transactions WHERE ${unrelatedFilter}`,
      unrelatedProdIds
    ),
    inventory_unrelated: await countTable(
      `SELECT COUNT(1) AS cnt FROM inventory WHERE ${unrelatedFilter}`,
      unrelatedProdIds
    ),
    product_variants_unrelated: await countTable(
      `SELECT COUNT(1) AS cnt FROM product_variants WHERE ${unrelatedFilter}`,
      unrelatedProdIds
    ),
    products_unrelated: unrelatedProdIds.length,
    users_non_designated: await countTable(
      "SELECT COUNT(1) AS cnt FROM users WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com')"
    ),
  };

  return {
    databaseName: recon.databaseName,
    preservedSystemTables: [
      "roles",
      "permissions",
      "role_permissions",
      "shop_location",
      "delivery_settings",
      "delivery_slots",
      "website_settings",
      "flyway_schema_history",
    ],
    preservedCatalogProductIds: Array.from(preserveIds),
    proposedDeletions,
  };
}

export async function executeSafeLocalTestCleanup(
  conn: DbConnectionLike,
  preview: CatalogImportPreview,
  options: { dryRun: boolean }
): Promise<CleanupExecutionResult> {
  const dry = await buildLocalTestCleanupDryRun(conn, preview);
  if (options.dryRun) {
    return { ...dry, dryRun: true, deletedCounts: {} };
  }

  const recon = await reconcileExistingCatalog(conn, preview);
  const unrelatedProdIds = recon.unrelatedTestDataProducts.map((x) => x.productId);
  const deletedCounts: Record<string, number> = {};

  await conn.beginTransaction();
  try {
    const del = async (key: string, sql: string, params: unknown[] = []) => {
      const [res] = await conn.execute(sql, params);
      deletedCounts[key] = res.affectedRows;
    };

    await del("refunds", "DELETE FROM refunds");
    await del("return_requests", "DELETE FROM return_requests");
    await del("payments", "DELETE FROM payments");
    await del("invoices", "DELETE FROM invoices");
    await del("support_tickets", "DELETE FROM support_tickets");
    await del("notifications", "DELETE FROM notifications");
    await del("order_items", "DELETE FROM order_items");
    await del("orders", "DELETE FROM orders");
    await del("cart_items", "DELETE FROM cart_items");
    await del("carts", "DELETE FROM carts");
    await del("reviews", "DELETE FROM reviews");
    await del("pet_profiles", "DELETE FROM pet_profiles");
    await del("customer_addresses", "DELETE FROM customer_addresses");
    await del("customers", "DELETE FROM customers");
    await del("coupons", "DELETE FROM coupons");

    if (unrelatedProdIds.length > 0) {
      const ph = unrelatedProdIds.map(() => "?").join(",");
      await del(
        "inventory_transactions_unrelated",
        `DELETE FROM inventory_transactions WHERE product_id IN (${ph})`,
        unrelatedProdIds
      );
      await del(
        "inventory_unrelated",
        `DELETE FROM inventory WHERE product_id IN (${ph})`,
        unrelatedProdIds
      );
      await del(
        "product_variants_unrelated",
        `DELETE FROM product_variants WHERE product_id IN (${ph})`,
        unrelatedProdIds
      );
      await del(
        "products_unrelated",
        `DELETE FROM products WHERE id IN (${ph})`,
        unrelatedProdIds
      );
    }

    await del(
      "users_non_designated",
      "DELETE FROM users WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com')"
    );

    await conn.commit();
    return { ...dry, dryRun: false, deletedCounts };
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}
