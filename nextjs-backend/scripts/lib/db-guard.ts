import { DbConnectionLike } from "./monge-importer";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export interface SafeDbTargetConfig {
  host: string;
  database: string;
  nodeEnv?: string;
  render?: string;
  allowLocalCatalogImport?: string;
  approvedImportDb?: string;
}

export function validateSafeCatalogTargetConfig(cfg: SafeDbTargetConfig): void {
  if (cfg.allowLocalCatalogImport !== "true") {
    throw new Error(
      "Aborted: ALLOW_LOCAL_CATALOG_IMPORT=true is required."
    );
  }
  if (cfg.nodeEnv === "production" || cfg.render === "true") {
    throw new Error(
      "Aborted: catalog import/rollback CLI is blocked in Render/production."
    );
  }
  const hostNorm = (cfg.host || "").trim().toLowerCase();
  if (!LOCAL_HOSTS.has(hostNorm)) {
    throw new Error(
      `Aborted: remote host "${cfg.host}" is rejected; only localhost/127.0.0.1 is allowed.`
    );
  }
  const approvedDb = (cfg.approvedImportDb || "").trim();
  if (!approvedDb || approvedDb !== "nova_petzlife_test") {
    throw new Error(
      `Aborted: APPROVED_IMPORT_DB must explicitly be 'nova_petzlife_test' (got "${approvedDb}").`
    );
  }
  if (cfg.database !== approvedDb) {
    throw new Error(
      `Aborted: target database "${cfg.database}" is not permitted.`
    );
  }
}

export async function assertVerifiedDisposableConnection(
  conn: DbConnectionLike,
  approvedDb = "nova_petzlife_test"
): Promise<string> {
  const [rows] = await conn.query<{ db: string | null }>(
    "SELECT DATABASE() AS db"
  );
  const actualDb = String(rows[0]?.db || "");
  if (!actualDb || actualDb === "nova_petzlife" || actualDb !== approvedDb) {
    throw new Error(
      `Aborted: SELECT DATABASE() returned "${actualDb}", expected "${approvedDb}".`
    );
  }
  return actualDb;
}
