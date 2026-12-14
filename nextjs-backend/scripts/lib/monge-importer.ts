import { CatalogImportPreview, normalizeProductBaseName } from "./monge-catalog";

export interface DbQueryResult {
  affectedRows: number;
  insertId: number;
}

export interface DbConnectionLike {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query<T = Record<string, unknown>>(sql: string, params?: any[]): Promise<[T[], unknown]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute(sql: string, params?: any[]): Promise<[DbQueryResult, unknown]>;
}

export interface StagingRowRecord {
  id: number;
  import_batch_id: string;
  source_sheet: string;
  source_row: number;
  source_sr_no: number | null;
  resolved_product_name: string;
  detected_brand: string | null;
  detected_pet_type: string | null;
  detected_category: string | null;
  raw_pack_size: string | null;
  normalized_pack_size: string | null;
  shipper_packing: string | null;
  valid_hsn: string | null;
  gst_rate_percent: number | null;
  dp_1: number | null;
  dp_2: number | null;
  mrp: number | null;
  scheme_discount_pct: number | null;
  new_mrp: number | null;
  import_status: string;
  approval_status: string;
  tax_verified: number | boolean;
  approved_selling_price: number | null;
  approved_purchase_cost: number | null;
}

export interface RejectedStagingRow {
  sourceSheet: string;
  sourceRow: number;
  productName: string;
  reason: string;
}

export interface CatalogImportOptions {
  importBatchId: string;
  requireTaxVerified?: boolean;
  allowUpdateApprovedPrices?: boolean;
  lockTimeoutSeconds?: number;
}

export interface CatalogImportResult {
  importBatchId: string;
  stagedCount?: number;
  approvedRowCount: number;
  rejectedRows: RejectedStagingRow[];
  createdProducts: number;
  skippedExistingProducts: number;
  createdVariants: number;
  updatedVariants: number;
  skippedExistingVariants: number;
}

const IMPORT_LOCK_NAME = "nova_petzlife_catalog_import";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 140);
}

export async function stageCatalogPreview(
  conn: DbConnectionLike,
  preview: CatalogImportPreview,
  importBatchId: string
): Promise<number> {
  if (!importBatchId.trim()) {
    throw new Error("importBatchId is required for staging");
  }
  await conn.beginTransaction();
  try {
    let count = 0;
    for (const row of preview.rows) {
      await conn.execute(
        `INSERT INTO catalog_import_staging (
          import_batch_id, source_sheet, source_row, source_sr_no, section_name,
          raw_product_name, resolved_product_name, is_continuation_row,
          detected_brand, detected_pet_type, detected_category,
          raw_pack_size, normalized_pack_size, shipper_packing,
          raw_hsn, valid_hsn, raw_gst, gst_rate_percent,
          dp_1, dp_2, mrp, scheme_discount_pct, new_mrp,
          import_status, approval_status, tax_verified, validation_issues_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?)
        ON DUPLICATE KEY UPDATE
          resolved_product_name = VALUES(resolved_product_name),
          normalized_pack_size = VALUES(normalized_pack_size),
          shipper_packing = VALUES(shipper_packing),
          raw_hsn = VALUES(raw_hsn),
          valid_hsn = VALUES(valid_hsn),
          raw_gst = VALUES(raw_gst),
          gst_rate_percent = VALUES(gst_rate_percent),
          dp_1 = VALUES(dp_1),
          dp_2 = VALUES(dp_2),
          mrp = VALUES(mrp),
          scheme_discount_pct = VALUES(scheme_discount_pct),
          new_mrp = VALUES(new_mrp),
          import_status = VALUES(import_status),
          validation_issues_json = VALUES(validation_issues_json)`,
        [
          importBatchId,
          row.sourceSheet,
          row.sourceRow,
          row.srNo,
          row.section,
          row.rawProductName,
          row.resolvedProductName,
          row.isContinuationRow ? 1 : 0,
          row.brand,
          row.petType,
          row.categoryName,
          row.rawPackSize,
          row.normalizedPackSize,
          row.shipperPacking,
          row.rawHsn,
          row.validHsn,
          row.rawGst,
          row.gstRatePercent,
          row.dp1,
          row.dp2,
          row.mrp,
          row.schemeDiscountPct,
          row.newMrp,
          row.importStatus,
          row.issues.length > 0 ? JSON.stringify(row.issues) : null,
        ]
      );
      count++;
    }
    await conn.commit();
    return count;
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

async function ensureBrandId(conn: DbConnectionLike, brandName: string | null): Promise<number> {
  const clean = (brandName || "Unassigned").trim();
  const slug = slugify(clean) || "unassigned";
  const [rows] = await conn.query<{ id: number }>(
    "SELECT id FROM brands WHERE slug = ? LIMIT 1",
    [slug]
  );
  if (rows.length > 0) return Number(rows[0].id);
  const [res] = await conn.execute(
    "INSERT INTO brands (name, slug, is_active, created_at, updated_at) VALUES (?, ?, 1, NOW(), NOW())",
    [clean, slug]
  );
  return res.insertId;
}

async function ensureCategoryId(conn: DbConnectionLike, categoryName: string | null): Promise<number> {
  const clean = (categoryName || "Pet Food").trim();
  const slug = slugify(clean) || "pet-food";
  const [rows] = await conn.query<{ id: number }>(
    "SELECT id FROM categories WHERE slug = ? LIMIT 1",
    [slug]
  );
  if (rows.length > 0) return Number(rows[0].id);
  const [res] = await conn.execute(
    "INSERT INTO categories (name, slug, is_active, created_at, updated_at) VALUES (?, ?, 1, NOW(), NOW())",
    [clean, slug]
  );
  return res.insertId;
}

export async function importApprovedCatalog(
  conn: DbConnectionLike,
  options: CatalogImportOptions
): Promise<CatalogImportResult> {
  const importBatchId = options.importBatchId.trim();
  if (!importBatchId) {
    throw new Error("importBatchId is required");
  }

  const requireTaxVerified = options.requireTaxVerified !== false;
  const allowUpdateApprovedPrices = Boolean(options.allowUpdateApprovedPrices);
  const lockTimeout = options.lockTimeoutSeconds ?? 5;

  const [lockRows] = await conn.query<{ acquired: number | null }>(
    "SELECT GET_LOCK(?, ?) AS acquired",
    [IMPORT_LOCK_NAME, lockTimeout]
  );
  if (Number(lockRows[0]?.acquired || 0) !== 1) {
    throw new Error("CONCURRENT_IMPORT_IN_PROGRESS");
  }

  try {
    await conn.beginTransaction();

    const [stagingRows] = await conn.query<StagingRowRecord>(
      `SELECT * FROM catalog_import_staging
       WHERE import_batch_id = ? AND rolled_back_at IS NULL
       ORDER BY source_sheet ASC, source_row ASC`,
      [importBatchId]
    );

    const rejectedRows: RejectedStagingRow[] = [];
    const approvedRows: StagingRowRecord[] = [];

    for (const row of stagingRows) {
      if (row.approval_status !== "APPROVED") {
        rejectedRows.push({
          sourceSheet: row.source_sheet,
          sourceRow: Number(row.source_row),
          productName: row.resolved_product_name,
          reason: `Unapproved staging row (approval_status=${row.approval_status})`,
        });
        continue;
      }
      if (row.import_status === "NEEDS_REVIEW" || row.import_status === "CONFLICT") {
        rejectedRows.push({
          sourceSheet: row.source_sheet,
          sourceRow: Number(row.source_row),
          productName: row.resolved_product_name,
          reason: `Unresolved validation status (${row.import_status})`,
        });
        continue;
      }
      if (requireTaxVerified && !Boolean(row.tax_verified)) {
        rejectedRows.push({
          sourceSheet: row.source_sheet,
          sourceRow: Number(row.source_row),
          productName: row.resolved_product_name,
          reason: "Tax/HSN not legally verified (tax_verified=0)",
        });
        continue;
      }
      if (row.approved_selling_price === null || row.approved_selling_price === undefined) {
        rejectedRows.push({
          sourceSheet: row.source_sheet,
          sourceRow: Number(row.source_row),
          productName: row.resolved_product_name,
          reason: "Missing explicit approved_selling_price (will not invent price from MRP/DP)",
        });
        continue;
      }
      approvedRows.push(row);
    }

    // Group approved rows by normalized product name so pack sizes become variants of one parent product
    const groups = new Map<string, StagingRowRecord[]>();
    for (const r of approvedRows) {
      const key = normalizeProductBaseName(r.resolved_product_name);
      const list = groups.get(key) || [];
      list.push(r);
      groups.set(key, list);
    }

    let createdProducts = 0;
    let skippedExistingProducts = 0;
    let createdVariants = 0;
    let updatedVariants = 0;
    let skippedExistingVariants = 0;

    for (const [groupKey, groupRows] of groups) {
      const canonical = groupRows[0];
      const brandId = await ensureBrandId(conn, canonical.detected_brand);
      const categoryId = await ensureCategoryId(conn, canonical.detected_category);

      // Match ONLY by stable product_group_key (NULL for genuine manual products, never overwritten by name)
      const [existingProd] = await conn.query<{ id: number }>(
        "SELECT id FROM products WHERE product_group_key = ? LIMIT 1",
        [groupKey]
      );

      let productId: number;
      if (existingProd.length > 0) {
        productId = Number(existingProd[0].id);
        skippedExistingProducts++;
      } else {
        const prodSlug = `${slugify(canonical.resolved_product_name)}-${canonical.source_sheet.toLowerCase()}-r${canonical.source_row}`;
        const prodSku = `CAT-${canonical.source_sheet.toUpperCase()}-R${canonical.source_row}`;
        const [insProd] = await conn.execute(
          `INSERT INTO products (
            name, slug, sku, brand_id, category_id, pet_type,
            description, base_price, purchase_cost, mrp,
            is_active, import_batch_id, product_group_key, source_sheet, source_row, source_sr_no,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?, NOW(), NOW())`,
          [
            canonical.resolved_product_name,
            prodSlug,
            prodSku,
            brandId,
            categoryId,
            canonical.detected_pet_type || "ALL",
            Number(canonical.approved_selling_price),
            canonical.approved_purchase_cost !== null
              ? Number(canonical.approved_purchase_cost)
              : null,
            canonical.mrp !== null ? Number(canonical.mrp) : null,
            importBatchId,
            groupKey,
            canonical.source_sheet,
            canonical.source_row,
            canonical.source_sr_no,
          ]
        );
        productId = insProd.insertId;
        createdProducts++;
      }

      for (const vRow of groupRows) {
        const [existingVar] = await conn.query<{ id: number }>(
          "SELECT id FROM product_variants WHERE source_sheet = ? AND source_row = ? LIMIT 1",
          [vRow.source_sheet, vRow.source_row]
        );

        const variantName = vRow.normalized_pack_size || vRow.raw_pack_size || "Standard";
        const variantSku = `CAT-${vRow.source_sheet.toUpperCase()}-R${vRow.source_row}`;

        if (existingVar.length > 0) {
          if (allowUpdateApprovedPrices) {
            await conn.execute(
              `UPDATE product_variants
               SET price = ?, purchase_cost = COALESCE(?, purchase_cost), mrp = COALESCE(?, mrp)
               WHERE id = ? AND import_batch_id = ?`,
              [
                Number(vRow.approved_selling_price),
                vRow.approved_purchase_cost !== null
                  ? Number(vRow.approved_purchase_cost)
                  : null,
                vRow.mrp !== null ? Number(vRow.mrp) : null,
                existingVar[0].id,
                importBatchId,
              ]
            );
            updatedVariants++;
          } else {
            skippedExistingVariants++;
          }
          continue;
        }

        // Insert variant and zero-stock inventory row (never convert shipper_packing into inventory!)
        const [insVar] = await conn.execute(
          `INSERT INTO product_variants (
            product_id, variant_name, sku, price, purchase_cost, mrp,
            is_active, import_batch_id, source_sheet, source_row, source_sr_no, shipper_packing,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, NOW(), NOW())`,
          [
            productId,
            variantName,
            variantSku,
            Number(vRow.approved_selling_price),
            vRow.approved_purchase_cost !== null
              ? Number(vRow.approved_purchase_cost)
              : null,
            vRow.mrp !== null ? Number(vRow.mrp) : null,
            importBatchId,
            vRow.source_sheet,
            vRow.source_row,
            vRow.source_sr_no,
            vRow.shipper_packing,
          ]
        );
        await conn.execute(
          `INSERT INTO inventory (
            product_id, variant_id, current_stock, reserved_stock, available_stock, updated_at
          ) VALUES (?, ?, 0, 0, 0, NOW())`,
          [productId, insVar.insertId]
        );
        createdVariants++;
      }
    }

    await conn.commit();
    return {
      importBatchId,
      approvedRowCount: approvedRows.length,
      rejectedRows,
      createdProducts,
      skippedExistingProducts,
      createdVariants,
      updatedVariants,
      skippedExistingVariants,
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn
      .query("SELECT RELEASE_LOCK(?)", [IMPORT_LOCK_NAME])
      .catch(() => {});
  }
}
