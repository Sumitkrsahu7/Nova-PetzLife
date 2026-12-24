import { execute, queryOne } from "./db";
import type { RowDataPacket } from "mysql2/promise";

let mediaTablePromise: Promise<void> | null = null;

function getTrustedMediaHosts(): Set<string> {
  const hosts = new Set<string>([
    "localhost:8080",
    "127.0.0.1:8080",
    "nova-petzlife.onrender.com",
    "novapetzlife.com",
    "www.novapetzlife.com",
    "admin.novapetzlife.com",
  ]);

  const extra = (process.env.ALLOWED_HOSTS || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  for (const h of extra) hosts.add(h);

  const publicApiBase = process.env.PUBLIC_API_URL?.trim();
  if (publicApiBase) {
    try {
      hosts.add(new URL(publicApiBase).host.toLowerCase());
    } catch {
      // Ignore malformed PUBLIC_API_URL
    }
  }
  return hosts;
}

export async function ensureMediaAssetsTable(): Promise<void> {
  if (!mediaTablePromise) {
    mediaTablePromise = execute(
      `CREATE TABLE IF NOT EXISTS media_assets (
        filename VARCHAR(255) NOT NULL PRIMARY KEY,
        mime_type VARCHAR(100) NOT NULL,
        size_bytes INT NOT NULL,
        data LONGBLOB NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    )
      .then(() => undefined)
      .catch(async (err) => {
        // If runtime DB user lacks CREATE privilege but V20 migration already created the table, verify readability
        try {
          await queryOne<RowDataPacket>("SELECT 1 FROM media_assets LIMIT 1");
          return;
        } catch {
          mediaTablePromise = null;
          throw err;
        }
      });
  }
  return mediaTablePromise;
}

export async function saveMediaAssetToDb(
  filename: string,
  mimeType: string,
  data: Buffer
): Promise<void> {
  await ensureMediaAssetsTable();
  await execute(
    `INSERT INTO media_assets (filename, mime_type, size_bytes, data, created_at)
     VALUES (?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       mime_type = VALUES(mime_type),
       size_bytes = VALUES(size_bytes),
       data = VALUES(data)`,
    [filename, mimeType, data.length, data]
  );
}

export async function getMediaAssetFromDb(
  filename: string
): Promise<{ mimeType: string; data: Buffer } | null> {
  await ensureMediaAssetsTable();
  const row = await queryOne<
    RowDataPacket & { mime_type: string; data: Buffer | Uint8Array }
  >(
    "SELECT mime_type, data FROM media_assets WHERE filename = ? LIMIT 1",
    [filename]
  );
  if (!row || !row.data) return null;
  return {
    mimeType: String(row.mime_type || "application/octet-stream"),
    data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
  };
}

export function resolvePublicMediaUrl(
  filename: string,
  headers: Pick<Headers, "get">
): string {
  const relativePath = `/api/v1/media/products/${filename}`;
  const publicApiBase = process.env.PUBLIC_API_URL?.trim().replace(/\/+$/, "");
  if (publicApiBase && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(publicApiBase)) {
    return `${publicApiBase}${relativePath}`;
  }

  const forwardedHost = (headers.get("x-forwarded-host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const directHost = (headers.get("host") || "").trim().toLowerCase();
  const candidateHost = forwardedHost || directHost;
  const trustedHosts = getTrustedMediaHosts();

  if (candidateHost && trustedHosts.has(candidateHost)) {
    const isLocal =
      candidateHost.startsWith("localhost:") ||
      candidateHost.startsWith("127.0.0.1:") ||
      candidateHost === "localhost" ||
      candidateHost === "127.0.0.1";
    const forwardedProto = (headers.get("x-forwarded-proto") || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : isLocal
          ? "http"
          : "https";
    return `${proto}://${candidateHost}${relativePath}`;
  }

  if (publicApiBase) {
    return `${publicApiBase}${relativePath}`;
  }
  return relativePath;
}
