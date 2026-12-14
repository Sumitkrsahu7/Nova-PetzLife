/**
 * Safe CLI wrapper for staging and importing approved catalog rows.
 * Fails closed unless targeting the approved local disposable database (nova_petzlife_test).
 */
import path from "path";
import mysql from "mysql2/promise";
import { parseMongeCatalog } from "./lib/monge-catalog";
import { importApprovedCatalog, stageCatalogPreview } from "./lib/monge-importer";
import {
  assertVerifiedDisposableConnection,
  validateSafeCatalogTargetConfig,
} from "./lib/db-guard";

async function main(): Promise<void> {
  const host = (process.env.DB_HOST || "127.0.0.1").trim();
  const database = (process.env.APPROVED_IMPORT_DB || "").trim();

  validateSafeCatalogTargetConfig({
    host,
    database,
    nodeEnv: process.env.NODE_ENV,
    render: process.env.RENDER,
    allowLocalCatalogImport: process.env.ALLOW_LOCAL_CATALOG_IMPORT,
    approvedImportDb: process.env.APPROVED_IMPORT_DB,
  });

  const batchId = (process.env.IMPORT_BATCH_ID || "").trim();
  if (!batchId) {
    throw new Error("IMPORT_BATCH_ID environment variable is required.");
  }

  const mode = (process.env.IMPORT_MODE || "stage-only").trim();
  const xlsPath = path.resolve(
    __dirname,
    "../../db/product-import/MONGE NEW MRP LIST.xls"
  );

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || "novapetz",
    password: process.env.DB_PASSWORD || "",
    database,
    allowPublicKeyRetrieval: true,
  });

  try {
    await assertVerifiedDisposableConnection(conn, database);

    if (mode === "stage-only") {
      const preview = parseMongeCatalog(xlsPath);
      const staged = await stageCatalogPreview(conn, preview, batchId);
      console.log(`Staged ${staged} rows into catalog_import_staging for batch ${batchId}.`);
    } else if (mode === "import-approved") {
      const res = await importApprovedCatalog(conn, {
        importBatchId: batchId,
        requireTaxVerified: process.env.REQUIRE_TAX_VERIFIED !== "false",
        allowUpdateApprovedPrices: process.env.ALLOW_PRICE_UPDATE === "true",
      });
      console.log("Approved catalog import result:", JSON.stringify(res, null, 2));
    } else {
      throw new Error(`Unsupported IMPORT_MODE: ${mode}`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
