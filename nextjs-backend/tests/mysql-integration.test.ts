import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import mysql, { Connection } from "mysql2/promise";
import { parseMongeCatalog } from "../scripts/lib/monge-catalog";
import {
  importApprovedCatalog,
  stageCatalogPreview,
} from "../scripts/lib/monge-importer";
import { rollbackCatalogBatch } from "../scripts/lib/monge-rollback";
import {
  executeSafeLocalTestCleanup,
  reconcileExistingCatalog,
} from "../scripts/lib/monge-reconciler";

const DISPOSABLE_DB = "nova_petzlife_test";

async function openDisposableConn(): Promise<Connection> {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || "novapetz",
    password: process.env.DB_PASSWORD || "",
    database: DISPOSABLE_DB,
    multipleStatements: true,
    allowPublicKeyRetrieval: true,
  });
  const [rows] = await conn.query<mysql.RowDataPacket[]>("SELECT DATABASE() AS db");
  assert.equal(rows[0]?.db, DISPOSABLE_DB, "Safety guard: must ONLY run on nova_petzlife_test");
  return conn;
}

async function resetDisposableSchema(conn: Connection): Promise<void> {
  await conn.query("SET FOREIGN_KEY_CHECKS = 0");
  const [tables] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
    [DISPOSABLE_DB]
  );
  for (const t of tables) {
    const name = String(t.table_name || t.TABLE_NAME);
    await conn.query(`DROP TABLE IF EXISTS \`${name}\``);
  }
  await conn.query("SET FOREIGN_KEY_CHECKS = 1");
}

function stripSqlCommentsAndSplit(sqlText: string): string[] {
  const lines = sqlText
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"));
  return lines
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function execSqlFile(
  conn: Connection,
  absPath: string,
  compatMode = false
): Promise<void> {
  let raw = fs.readFileSync(absPath, "utf8");
  if (!compatMode) {
    await conn.query(raw);
    return;
  }
  raw = raw.replace(/ADD COLUMN IF NOT EXISTS/gi, "ADD COLUMN");
  const stmts = stripSqlCommentsAndSplit(raw);
  for (const stmt of stmts) {
    try {
      await conn.query(stmt);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "ER_DUP_FIELDNAME") {
        continue;
      }
      throw err;
    }
  }
}

test("MySQL 8.0.43 fresh-install baseline + real importer grouping + concurrency + rollback", async () => {
  const conn = await openDisposableConn();
  const conn2 = await openDisposableConn();

  try {
    await resetDisposableSchema(conn);

    // 1. Fresh-install consolidated schema + clean baseline data
    await execSqlFile(
      conn,
      path.resolve(__dirname, "../../db/fresh-install/01_schema_consolidated.sql")
    );
    await execSqlFile(
      conn,
      path.resolve(__dirname, "../../db/fresh-install/02_baseline_system_data.sql")
    );

    const [prodCountInit] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM products"
    );
    assert.equal(Number(prodCountInit[0].cnt), 0, "Fresh install must have 0 demo products");

    // 2. Insert a genuine pre-existing manual product (NULL batch/group key)
    await conn.execute("INSERT INTO brands (name, slug, is_active) VALUES ('ManualBrand', 'manual-brand', 1)");
    await conn.execute("INSERT INTO categories (name, slug, is_active) VALUES ('ManualCat', 'manual-cat', 1)");
    const [manualRes] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO products (name, slug, sku, brand_id, category_id, base_price, is_active)
       VALUES ('All4Pets - Mr. Puppy', 'manual-mr-puppy', 'MANUAL-001', 1, 1, 550.00, 1)`
    );
    const manualProductId = manualRes.insertId;

    // 3. Stage real MONGE NEW MRP LIST.xls rows into catalog_import_staging
    const xlsPath = path.resolve(__dirname, "../../db/product-import/MONGE NEW MRP LIST.xls");
    const preview = parseMongeCatalog(xlsPath);
    const batchId = "mysql-test-batch-01";
    const staged = await stageCatalogPreview(conn, preview, batchId);
    assert.equal(staged, 98);

    // 4. Approve ONLY Sheet3 R5 (3 kg) first -> Run 1
    await conn.execute(
      `UPDATE catalog_import_staging
       SET approval_status = 'APPROVED', tax_verified = 1, approved_selling_price = 1650.00, approved_purchase_cost = 882.00
       WHERE import_batch_id = ? AND source_sheet = 'Sheet3' AND source_row = 5`,
      [batchId]
    );
    const run1 = await importApprovedCatalog(conn, { importBatchId: batchId });
    assert.equal(run1.createdProducts, 1);
    assert.equal(run1.createdVariants, 1);

    // 5. Approve Sheet3 R4 (1 kg) and R6 (10 kg) -> Run 2 must attach to the SAME parent product!
    await conn.execute(
      `UPDATE catalog_import_staging
       SET approval_status = 'APPROVED', tax_verified = 1, approved_selling_price = mrp, approved_purchase_cost = dp_1
       WHERE import_batch_id = ? AND source_sheet = 'Sheet3' AND source_row IN (4, 6)`,
      [batchId]
    );
    const run2 = await importApprovedCatalog(conn, { importBatchId: batchId });
    assert.equal(run2.createdProducts, 0, "Must reuse existing parent product by product_group_key");
    assert.equal(run2.skippedExistingProducts, 1);
    assert.equal(run2.createdVariants, 2);

    // Verify 1 parent batch product with 3 variants, and manual product untouched
    const [batchProds] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT id, product_group_key FROM products WHERE import_batch_id = ?",
      [batchId]
    );
    assert.equal(batchProds.length, 1);
    assert.equal(batchProds[0].product_group_key, "all4pets - mr. puppy");

    const [batchVars] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT pv.id, pv.variant_name, pv.source_sheet, pv.source_row, pv.shipper_packing,
              COALESCE(i.available_stock, 0) AS available_stock
       FROM product_variants pv
       LEFT JOIN inventory i ON i.variant_id = pv.id
       WHERE pv.product_id = ?
       ORDER BY pv.source_row`,
      [batchProds[0].id]
    );
    assert.equal(batchVars.length, 3);
    assert.deepEqual(
      batchVars.map((v) => v.variant_name),
      ["1 kg", "3 kg", "10 kg"]
    );
    assert.equal(Number(batchVars[0].available_stock), 0);

    const [manualCheck] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT base_price, import_batch_id FROM products WHERE id = ?",
      [manualProductId]
    );
    assert.equal(Number(manualCheck[0].base_price), 550);
    assert.equal(manualCheck[0].import_batch_id, null);

    // 6. Repeat import idempotency
    const run3 = await importApprovedCatalog(conn, { importBatchId: batchId });
    assert.equal(run3.createdProducts, 0);
    assert.equal(run3.createdVariants, 0);
    assert.equal(run3.skippedExistingVariants, 3);

    // 7. Concurrent GET_LOCK protection across two real MySQL connections
    const [lockRes] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT GET_LOCK('nova_petzlife_catalog_import', 1) AS acq"
    );
    assert.equal(Number(lockRes[0].acq), 1);
    await assert.rejects(
      () => importApprovedCatalog(conn2, { importBatchId: batchId, lockTimeoutSeconds: 0 }),
      /CONCURRENT_IMPORT_IN_PROGRESS/
    );
    await conn.query("SELECT RELEASE_LOCK('nova_petzlife_catalog_import')");

    // 8. Rollback protection: reference variant[0] by order_items and variant[1] by inventory_transactions (stock=0)
    await conn.execute(
      `INSERT INTO customers (email, first_name, last_name, is_guest) VALUES ('test-cust@example.com', 'Test', 'User', 0)`
    );
    const [custRows] = await conn.query<mysql.RowDataPacket[]>("SELECT LAST_INSERT_ID() AS id");
    await conn.execute(
      `INSERT INTO orders (order_number, customer_id, order_status, total_amount, final_payable_amount, payment_status, payment_method, delivery_address_json, shop_distance_km)
       VALUES ('ORD-TEST-1', ?, 'CONFIRMED', 595, 595, 'PAID', 'UPI', '{"city":"Thiruvananthapuram","state":"Kerala"}', 1.50)`,
      [custRows[0].id]
    );
    const [ordRows] = await conn.query<mysql.RowDataPacket[]>("SELECT LAST_INSERT_ID() AS id");
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, variant_id, product_name, brand_name, sku, quantity, unit_price, total_price, return_policy_snapshot, refund_policy_snapshot)
       VALUES (?, ?, ?, 'All4Pets - Mr. Puppy', 'All4Pets', 'CAT-SHEET3-R4', 1, 595, 595, '{}', '{}')`,
      [ordRows[0].id, batchProds[0].id, batchVars[0].id]
    );
    await conn.execute(
      `INSERT INTO inventory_transactions (product_id, variant_id, transaction_type, quantity, notes)
       VALUES (?, ?, 'ADJUSTMENT', 0, 'test history')`,
      [batchProds[0].id, batchVars[1].id]
    );

    const dryRb = await rollbackCatalogBatch(conn, { importBatchId: batchId, dryRun: true });
    assert.equal(dryRb.deletedVariants, 1); // Only variant[2] (10 kg) is unreferenced
    assert.equal(dryRb.retainedVariants.length, 2);
    assert.equal(dryRb.deletedProducts, 0); // Parent retained because 2 variants are retained

    const liveRb = await rollbackCatalogBatch(conn, { importBatchId: batchId, dryRun: false });
    assert.equal(liveRb.deletedVariants, 1);
    assert.equal(liveRb.deletedProducts, 0);

    // Repeat rollback is idempotent
    const repeatRb = await rollbackCatalogBatch(conn, { importBatchId: batchId, dryRun: false });
    assert.equal(repeatRb.deletedVariants, 0);
    assert.equal(repeatRb.deletedProducts, 0);

    // 9. Verify reviews and inventory_batches explicitly block rollback (no cascade delete)
    const batchId2 = "mysql-test-batch-02";
    await conn.execute(
      `INSERT INTO catalog_import_staging (
         import_batch_id, source_sheet, source_row, resolved_product_name,
         raw_pack_size, normalized_pack_size, import_status, approval_status, tax_verified, approved_selling_price
       ) VALUES
         (?, 'Sheet3', 40, 'Monge Test Review Guard', '100 g', '100 g', 'STRUCTURALLY_VALID', 'APPROVED', 1, 150),
         (?, 'Sheet3', 41, 'Monge Test Batch Guard', '100 g', '100 g', 'STRUCTURALLY_VALID', 'APPROVED', 1, 150)`,
      [batchId2, batchId2]
    );
    await importApprovedCatalog(conn, { importBatchId: batchId2 });

    const [guardProds] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT id, product_group_key FROM products WHERE source_sheet = 'Sheet3' AND source_row IN (40, 41) ORDER BY source_row"
    );
    const revProdId = guardProds[0].id;
    const batchProdId = guardProds[1].id;
    const [batchGuardVars] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT id FROM product_variants WHERE product_id = ? LIMIT 1",
      [batchProdId]
    );

    await conn.execute(
      `INSERT INTO reviews (product_id, customer_id, rating, comment, status)
       VALUES (?, ?, 5, 'Verified review', 'APPROVED')`,
      [revProdId, custRows[0].id]
    );
    await conn.execute(
      `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity)
       VALUES (?, ?, 'BATCH-001', '2027-12-31', 10)`,
      [batchProdId, batchGuardVars[0].id]
    );

    const guardRb = await rollbackCatalogBatch(conn, { importBatchId: batchId2, dryRun: false });
    assert.ok(
      guardRb.retainedProducts.some((r) => r.id === Number(revProdId) && r.reason === "REFERENCED_BY_REVIEWS")
    );
    assert.ok(
      guardRb.retainedVariants.some((r) => r.id === Number(batchGuardVars[0].id) && r.reason === "REFERENCED_BY_INVENTORY_BATCH")
    );

    // 10. Catalog reconciliation idempotency + safe local test cleanup preserving Excel catalog
    const [unrelRes] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO products (name, slug, sku, brand_id, category_id, base_price, is_active)
       VALUES ('Demo Royal Canin Test', 'demo-rc-test', 'DEMO-RC-001', 1, 1, 1000, 1)`
    );

    const recon1 = await reconcileExistingCatalog(conn, preview);
    const recon2 = await reconcileExistingCatalog(conn, preview);
    assert.deepEqual(recon1, recon2, "Reconciliation must be 100% idempotent");
    // manualProductId + batchProds[0] share "all4pets - mr. puppy", so duplicate is detected!
    assert.ok(recon1.duplicatesDetected.length >= 1);
    assert.ok(recon1.unrelatedTestDataProducts.some((u) => u.productId === unrelRes.insertId));

    const dryClean = await executeSafeLocalTestCleanup(conn, preview, { dryRun: true });
    assert.equal(dryClean.dryRun, true);
    assert.ok(dryClean.proposedDeletions.products_unrelated >= 1);

    const liveClean = await executeSafeLocalTestCleanup(conn, preview, { dryRun: false });
    assert.equal(liveClean.dryRun, false);
    assert.ok(liveClean.deletedCounts.products_unrelated >= 1);

    // Excel-derived catalog product (batchProds[0]) or manualProductId remains intact while unrelated demo product was removed
    const [keptCheck] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT COUNT(1) AS cnt FROM products WHERE id = ?",
      [manualProductId]
    );
    const [removedCheck] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT COUNT(1) AS cnt FROM products WHERE id = ?",
      [unrelRes.insertId]
    );
    assert.equal(Number(keptCheck[0].cnt), 1, "Matched catalog product must be preserved");
    assert.equal(Number(removedCheck[0].cnt), 0, "Unrelated demo product must be removed");
  } finally {
    await conn.end();
    await conn2.end();
  }
});

test("MySQL 8.0.43 existing-DB upgrade path V1..V17 succeeds cleanly", async () => {
  const conn = await openDisposableConn();
  try {
    await resetDisposableSchema(conn);

    const migDir = path.resolve(__dirname, "../../backend/target/classes/db/migration");
    const dbMigDir = path.resolve(__dirname, "../../db/migrations");

    const orderedFiles = [
      path.join(dbMigDir, "V1__initial_schema.sql"),
      path.join(dbMigDir, "V2__seed_baseline_data.sql"),
      path.join(dbMigDir, "V3__google_reviews_and_media.sql"),
      path.join(dbMigDir, "V4__demo_test_data_seed.sql"),
      path.join(migDir, "V5__feature_enhancements.sql"),
      path.join(migDir, "V6__performance_indexes_and_optimizations.sql"),
      path.join(migDir, "V7__create_refresh_tokens.sql"),
      path.join(migDir, "V8__create_password_reset_tokens.sql"),
      path.join(migDir, "V9__add_pet_profile_admin_feedback.sql"),
      path.join(migDir, "V10__product_gallery_oauth_and_reports.sql"),
      path.join(migDir, "V11__invoice_stability_and_payment_attribution.sql"),
      path.join(migDir, "V12__product_archival_and_google_places.sql"),
      path.join(migDir, "V13__guest_ticket_access_security.sql"),
      path.join(migDir, "V14__production_demo_data_sanitization.sql"),
      path.join(migDir, "V15__refund_recovery_lease_and_idempotency.sql"),
      path.join(dbMigDir, "V16__gst_pricing_margin_and_inventory_fixes.sql"),
      path.join(dbMigDir, "V17__catalog_import_staging_and_traceability.sql"),
    ];

    for (const f of orderedFiles) {
      const isLegacyV5 = path.basename(f).startsWith("V5__");
      await execSqlFile(conn, f, isLegacyV5);
    }

    const [ukCheck] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT index_name FROM information_schema.statistics
       WHERE table_schema = ? AND table_name = 'products'
         AND index_name IN ('uk_products_group_key', 'uk_products_source_ref')`,
      [DISPOSABLE_DB]
    );
    assert.ok(ukCheck.length >= 2, "V17 unique indexes must exist after V1..V17 upgrade");
  } finally {
    await conn.end();
  }
});
