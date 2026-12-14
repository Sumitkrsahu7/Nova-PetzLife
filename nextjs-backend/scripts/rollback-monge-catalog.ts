/**
 * Safe CLI wrapper for batch catalog rollback (defaults to dryRun=true).
 * Fails closed unless targeting the approved local disposable database (nova_petzlife_test).
 */
import mysql from "mysql2/promise";
import { rollbackCatalogBatch } from "./lib/monge-rollback";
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
  const dryRun = process.env.ROLLBACK_CONFIRM !== "true";
  const purgeStaging = process.env.PURGE_STAGING === "true";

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

    const res = await rollbackCatalogBatch(conn, {
      importBatchId: batchId,
      dryRun,
      purgeStaging,
    });
    console.log("Batch rollback result:", JSON.stringify(res, null, 2));
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
