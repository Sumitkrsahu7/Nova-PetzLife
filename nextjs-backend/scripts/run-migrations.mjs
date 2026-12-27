import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, "..");
const DEFAULT_MIGRATIONS_DIR = path.join(BACKEND_ROOT, "migrations");
const LOCK_NAME = "novapetz_nextjs_migrations";
const LOCK_TIMEOUT_SEC = Number(process.env.MIGRATION_LOCK_TIMEOUT_SEC || 30);

function loadDotEnvIfPresent() {
  const envPath = path.join(BACKEND_ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function parseJdbcMysqlUrl(jdbcUrl) {
  try {
    const cleaned = jdbcUrl.replace(/^jdbc:/i, "");
    const u = new URL(cleaned);
    const useSsl = u.searchParams.get("useSSL")?.toLowerCase() === "true";
    return {
      host: u.hostname || undefined,
      port: u.port ? Number(u.port) : 3306,
      database: u.pathname ? u.pathname.replace(/^\//, "") : undefined,
      useSsl,
    };
  } catch {
    return {};
  }
}

function isLoopbackHost(hostname) {
  if (!hostname) return false;
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function buildConnectionConfig() {
  const rejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false";

  if (process.env.DATABASE_URL) {
    let dbUri = process.env.DATABASE_URL;
    let useSsl = process.env.DB_SSL?.toLowerCase() === "true";
    try {
      const parsed = new URL(dbUri);
      const sslParam = (
        parsed.searchParams.get("ssl") ||
        parsed.searchParams.get("sslMode") ||
        ""
      ).toLowerCase();
      if (
        sslParam === "true" ||
        sslParam === "required" ||
        sslParam === "verify_identity" ||
        sslParam === "verify_ca"
      ) {
        useSsl = true;
      }
      if (!parsed.searchParams.has("allowPublicKeyRetrieval")) {
        if (
          isLoopbackHost(parsed.hostname) ||
          process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true"
        ) {
          parsed.searchParams.set("allowPublicKeyRetrieval", "true");
          dbUri = parsed.toString();
        }
      }
    } catch {
      // Keep original URI
    }
    return {
      uri: dbUri,
      ...(useSsl ? { ssl: { rejectUnauthorized } } : {}),
      multipleStatements: true,
    };
  }

  const jdbc = process.env.SPRING_DATASOURCE_URL
    ? parseJdbcMysqlUrl(process.env.SPRING_DATASOURCE_URL)
    : {};

  const host = process.env.DB_HOST || jdbc.host || "localhost";
  const port = Number(process.env.DB_PORT || jdbc.port || 3306);
  const user =
    process.env.DB_USER ||
    process.env.DB_USERNAME ||
    process.env.SPRING_DATASOURCE_USERNAME ||
    "novapetz";
  const password =
    process.env.DB_PASSWORD || process.env.SPRING_DATASOURCE_PASSWORD || "";
  const database = process.env.DB_NAME || jdbc.database || "nova_petzlife";
  const useSsl =
    process.env.DB_SSL?.toLowerCase() === "true" || Boolean(jdbc.useSsl);

  return {
    host,
    port,
    user,
    password,
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized } } : {}),
    multipleStatements: true,
  };
}

function sha256Normalized(content) {
  const normalized = content.replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function listMigrationFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^V\d+__.*\.sql$/i.test(f))
    .map((filename) => {
      const m = filename.match(/^V(\d+)__/i);
      return {
        version: m[1],
        versionNum: Number(m[1]),
        filename,
        fullPath: path.join(dir, filename),
      };
    })
    .sort((a, b) => a.versionNum - b.versionNum || a.filename.localeCompare(b.filename));
}

export async function runMigrations(options = {}) {
  loadDotEnvIfPresent();
  const migrationsDir =
    options.migrationsDir || process.env.MIGRATIONS_DIR || DEFAULT_MIGRATIONS_DIR;
  const trackingTable =
    options.trackingTable ||
    process.env.MIGRATION_TRACKING_TABLE ||
    "nextjs_schema_migrations";

  const files = listMigrationFiles(migrationsDir);
  if (files.length === 0) {
    console.log(`[migrate] No migration files found in ${migrationsDir}.`);
    return { applied: [], skipped: [] };
  }

  const conn = await mysql.createConnection(buildConnectionConfig());
  let lockAcquired = false;
  const applied = [];
  const skipped = [];

  try {
    const [lockRows] = await conn.query(
      "SELECT GET_LOCK(?, ?) AS acquired",
      [LOCK_NAME, LOCK_TIMEOUT_SEC]
    );
    lockAcquired = Number(lockRows?.[0]?.acquired) === 1;
    if (!lockAcquired) {
      throw new Error(
        `Could not acquire MySQL migration lock "${LOCK_NAME}" within ${LOCK_TIMEOUT_SEC}s. Another deployment may be running.`
      );
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${trackingTable}\` (
        \`id\` BIGINT NOT NULL AUTO_INCREMENT,
        \`version\` VARCHAR(50) NOT NULL,
        \`filename\` VARCHAR(255) NOT NULL,
        \`checksum\` VARCHAR(64) NOT NULL,
        \`status\` VARCHAR(20) NOT NULL,
        \`execution_time_ms\` INT NOT NULL DEFAULT 0,
        \`error_message\` TEXT NULL,
        \`started_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`applied_at\` DATETIME NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uk_nsm_filename\` (\`filename\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    for (const file of files) {
      const sql = fs.readFileSync(file.fullPath, "utf8");
      const checksum = sha256Normalized(sql);

      const [existingRows] = await conn.query(
        `SELECT id, checksum, status FROM \`${trackingTable}\` WHERE filename = ? LIMIT 1`,
        [file.filename]
      );
      const existing = existingRows[0];

      if (existing) {
        if (existing.status === "APPLIED") {
          if (existing.checksum !== checksum) {
            throw new Error(
              `Checksum mismatch for already-applied migration "${file.filename}". Expected ${existing.checksum}, got ${checksum}. Refusing to proceed.`
            );
          }
          console.log(`[migrate] Skipping already applied: ${file.filename}`);
          skipped.push(file.filename);
          continue;
        }
        if (existing.status === "RUNNING") {
          throw new Error(
            `Migration "${file.filename}" is stuck in RUNNING state from an interrupted run. Manual inspection required before retrying.`
          );
        }
        // Prior FAILED attempt: update to RUNNING and retry (migrations must be idempotent)
        await conn.execute(
          `UPDATE \`${trackingTable}\` SET status = 'RUNNING', checksum = ?, error_message = NULL, started_at = NOW(), applied_at = NULL WHERE id = ?`,
          [checksum, existing.id]
        );
      } else {
        await conn.execute(
          `INSERT INTO \`${trackingTable}\` (version, filename, checksum, status, started_at) VALUES (?, ?, ?, 'RUNNING', NOW())`,
          [file.version, file.filename, checksum]
        );
      }

      const startMs = Date.now();
      try {
        console.log(`[migrate] Applying ${file.filename} (sha256=${checksum.slice(0, 12)}...)`);
        await conn.query(sql);
        const elapsed = Date.now() - startMs;
        await conn.execute(
          `UPDATE \`${trackingTable}\` SET status = 'APPLIED', execution_time_ms = ?, error_message = NULL, applied_at = NOW() WHERE filename = ?`,
          [elapsed, file.filename]
        );
        console.log(`[migrate] Applied ${file.filename} in ${elapsed}ms`);
        applied.push(file.filename);
      } catch (err) {
        const elapsed = Date.now() - startMs;
        const msg = err instanceof Error ? err.message : String(err);
        await conn
          .execute(
            `UPDATE \`${trackingTable}\` SET status = 'FAILED', execution_time_ms = ?, error_message = ? WHERE filename = ?`,
            [elapsed, msg.slice(0, 4000), file.filename]
          )
          .catch(() => {});
        console.error(
          `[migrate] FAILED ${file.filename}: ${msg}\n` +
            `[migrate] NOTE: MySQL DDL statements commit implicitly; statements executed before the failure are NOT rolled back.`
        );
        if (err && typeof err === "object" && "code" in err && err.code === "ER_CANNOT_ADD_FOREIGN") {
          try {
            const [tbls] = await conn.query(
              `SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('orders','products','users','inventory_batches','order_item_batch_allocations','admin_notifications','admin_notification_reads')`
            );
            console.error("[migrate] FK diagnostic tables:", JSON.stringify(tbls));
          } catch {}
        }
        throw err;
      }
    }

    return { applied, skipped };
  } finally {
    if (lockAcquired) {
      await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {});
    }
    await conn.end().catch(() => {});
  }
}

const isDirectCli =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectCli) {
  runMigrations()
    .then((res) => {
      console.log(
        `[migrate] Complete. Applied: ${res.applied.length}, Skipped: ${res.skipped.length}`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error("[migrate] Migration aborted:", err?.message || err);
      process.exit(1);
    });
}
