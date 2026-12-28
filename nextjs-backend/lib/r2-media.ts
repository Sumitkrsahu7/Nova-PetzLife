import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { badRequest, notFound } from "@/lib/api-response";
import { getMediaAssetFromDb } from "@/lib/media-storage";

export interface R2MediaConfig {
  enabled: boolean;
  valid: boolean;
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  keyPrefix: string;
  timeoutMs: number;
  error?: string;
}

export interface R2MediaObject {
  body: ReadableStream<Uint8Array> | Uint8Array;
  contentType?: string;
  contentLength?: number;
  etag?: string;
}

export interface R2ClientLike {
  send(
    command: GetObjectCommand,
    options?: { abortSignal?: AbortSignal }
  ): Promise<{
    Body?: unknown;
    ContentType?: string;
    ContentLength?: number;
    ETag?: string;
  }>;
}

const DEFAULT_R2_KEY_PREFIX = "products";
const DEFAULT_R2_READ_TIMEOUT_MS = 3000;
const MIN_R2_READ_TIMEOUT_MS = 250;
const MAX_R2_READ_TIMEOUT_MS = 30000;

let cachedClientSignature: string | null = null;
let cachedClient: S3Client | null = null;

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1";
}

function normalizePrefix(value: string | undefined): string {
  const raw = (value ?? DEFAULT_R2_KEY_PREFIX).trim();
  if (!raw) return "";
  return raw.replace(/^\/+|\/+$/g, "");
}

function parseTimeoutMs(value: string | undefined): {
  timeoutMs: number;
  error?: string;
} {
  if (!value || !value.trim()) {
    return { timeoutMs: DEFAULT_R2_READ_TIMEOUT_MS };
  }
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return {
      timeoutMs: DEFAULT_R2_READ_TIMEOUT_MS,
      error: "R2_READ_TIMEOUT_MS must be a positive integer",
    };
  }
  const clamped = Math.min(
    MAX_R2_READ_TIMEOUT_MS,
    Math.max(MIN_R2_READ_TIMEOUT_MS, parsed)
  );
  return { timeoutMs: clamped };
}

/**
 * Loads and validates Cloudflare R2 read configuration from server-side
 * environment variables. Disabled by default; missing credentials never throw
 * when R2_READ_ENABLED is false.
 */
export function getR2MediaConfig(
  env: NodeJS.ProcessEnv = process.env
): R2MediaConfig {
  const enabled = isTruthyEnv(env.R2_READ_ENABLED);
  const accountId = env.R2_ACCOUNT_ID?.trim() ?? "";
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  const bucketName = env.R2_BUCKET_NAME?.trim() ?? "";
  const keyPrefix = normalizePrefix(env.R2_KEY_PREFIX);
  const { timeoutMs, error: timeoutError } = parseTimeoutMs(
    env.R2_READ_TIMEOUT_MS
  );

  if (!enabled) {
    return {
      enabled: false,
      valid: true,
      accountId,
      accessKeyId,
      secretAccessKey,
      bucketName,
      keyPrefix,
      timeoutMs,
    };
  }

  const missing: string[] = [];
  if (!accountId) missing.push("R2_ACCOUNT_ID");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucketName) missing.push("R2_BUCKET_NAME");

  if (missing.length > 0) {
    return {
      enabled: true,
      valid: false,
      accountId,
      accessKeyId,
      secretAccessKey,
      bucketName,
      keyPrefix,
      timeoutMs,
      error: `Missing required R2 configuration: ${missing.join(", ")}`,
    };
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(accountId)) {
    return {
      enabled: true,
      valid: false,
      accountId,
      accessKeyId,
      secretAccessKey,
      bucketName,
      keyPrefix,
      timeoutMs,
      error: "R2_ACCOUNT_ID contains invalid characters",
    };
  }

  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName)) {
    return {
      enabled: true,
      valid: false,
      accountId,
      accessKeyId,
      secretAccessKey,
      bucketName,
      keyPrefix,
      timeoutMs,
      error: "R2_BUCKET_NAME is not a valid bucket name",
    };
  }

  if (timeoutError) {
    return {
      enabled: true,
      valid: false,
      accountId,
      accessKeyId,
      secretAccessKey,
      bucketName,
      keyPrefix,
      timeoutMs,
      error: timeoutError,
    };
  }

  return {
    enabled: true,
    valid: true,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    keyPrefix,
    timeoutMs,
  };
}

export function buildR2ProductObjectKey(
  filename: string,
  keyPrefix = DEFAULT_R2_KEY_PREFIX
): string {
  const cleanName = pathSafeFilename(filename);
  const cleanPrefix = normalizePrefix(keyPrefix);
  return cleanPrefix ? `${cleanPrefix}/${cleanName}` : cleanName;
}

function pathSafeFilename(filename: string): string {
  if (
    !filename ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.includes("..")
  ) {
    throw new Error("Invalid media filename");
  }
  return filename;
}

function getOrCreateR2Client(config: R2MediaConfig): S3Client {
  const signature = `${config.accountId}:${config.accessKeyId}:${config.secretAccessKey}`;
  if (cachedClient && cachedClientSignature === signature) {
    return cachedClient;
  }

  cachedClient = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    maxAttempts: 1,
  });
  cachedClientSignature = signature;
  return cachedClient;
}

function toWebStreamOrBytes(
  body: unknown
): ReadableStream<Uint8Array> | Uint8Array | null {
  if (!body) return null;

  if (body instanceof Uint8Array) {
    return body;
  }

  if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
    return body as ReadableStream<Uint8Array>;
  }

  const maybeSdkStream = body as {
    transformToWebStream?: () => ReadableStream<Uint8Array>;
  };
  if (typeof maybeSdkStream.transformToWebStream === "function") {
    return maybeSdkStream.transformToWebStream();
  }

  if (body instanceof Readable) {
    return Readable.toWeb(body) as ReadableStream<Uint8Array>;
  }

  return null;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    record.name === "NoSuchKey" ||
    record.name === "NotFound" ||
    record.Code === "NoSuchKey" ||
    record.$metadata?.httpStatusCode === 404
  );
}

/**
 * Attempts to read a product media object from Cloudflare R2 when
 * R2_READ_ENABLED=true. Returns null on disabled config, invalid config,
 * missing object (NoSuchKey/404), timeout, or transient error so callers can
 * safely fall back to disk and MySQL storage.
 */
export async function getMediaObjectFromR2(
  filename: string,
  deps?: {
    env?: NodeJS.ProcessEnv;
    client?: R2ClientLike;
  }
): Promise<R2MediaObject | null> {
  const config = getR2MediaConfig(deps?.env);
  if (!config.enabled) {
    return null;
  }

  if (!config.valid) {
    console.warn(`R2 read skipped: ${config.error}`);
    return null;
  }

  const key = buildR2ProductObjectKey(filename, config.keyPrefix);
  const client = deps?.client ?? getOrCreateR2Client(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: config.bucketName,
        Key: key,
      }),
      { abortSignal: controller.signal }
    );

    const streamOrBytes = toWebStreamOrBytes(response.Body);
    if (!streamOrBytes) {
      return null;
    }

    return {
      body: streamOrBytes,
      contentType: response.ContentType,
      contentLength:
        typeof response.ContentLength === "number" &&
        Number.isFinite(response.ContentLength) &&
        response.ContentLength >= 0
          ? response.ContentLength
          : undefined,
      etag: response.ETag,
    };
  } catch (err) {
    if (isNotFoundError(err)) {
      return null;
    }
    const errName =
      err && typeof err === "object" && "name" in err
        ? String((err as { name?: unknown }).name)
        : "Error";
    const errMessage =
      err instanceof Error ? err.message : "Unknown R2 read error";
    console.error(`R2 media read fallback (${errName}): ${errMessage}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const PRODUCT_MEDIA_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

export interface ProductMediaDeps {
  getFromR2?: (filename: string) => Promise<R2MediaObject | null>;
  readDiskFile?: (filePath: string) => Promise<Buffer>;
  getFromDb?: (
    filename: string
  ) => Promise<{ mimeType: string; data: Buffer } | null>;
  candidateDirs?: string[];
}

function buildMediaHeaders(
  contentType: string,
  contentLength?: number
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (
    typeof contentLength === "number" &&
    Number.isFinite(contentLength) &&
    contentLength >= 0
  ) {
    headers["Content-Length"] = String(contentLength);
  }
  return headers;
}

export async function serveProductMedia(
  filename: string,
  deps?: ProductMediaDeps
): Promise<NextResponse> {
  if (
    !/^[a-zA-Z0-9._-]+$/.test(filename) ||
    filename.includes("..") ||
    filename.startsWith(".")
  ) {
    return badRequest("Invalid filename");
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType = PRODUCT_MEDIA_MIME[ext];
  if (!contentType) {
    return notFound("File not found");
  }

  try {
    const r2Asset = await (deps?.getFromR2 ?? getMediaObjectFromR2)(filename);
    if (r2Asset) {
      return new NextResponse(r2Asset.body as BodyInit, {
        status: 200,
        headers: buildMediaHeaders(contentType, r2Asset.contentLength),
      });
    }
  } catch (err) {
    console.error("Media R2 read error:", err);
  }

  const candidateDirs =
    deps?.candidateDirs ??
    [
      process.env.MEDIA_UPLOAD_DIR?.trim(),
      path.join(process.cwd(), "uploads", "products"),
      path.join(os.tmpdir(), "nova-petzlife-uploads", "products"),
    ].filter((d): d is string => Boolean(d));

  const readDiskFile = deps?.readDiskFile ?? ((p: string) => fs.readFile(p));

  for (const dir of candidateDirs) {
    try {
      const data = await readDiskFile(path.join(dir, filename));
      return new NextResponse(new Uint8Array(data), {
        status: 200,
        headers: buildMediaHeaders(contentType, data.byteLength),
      });
    } catch {
      // Try next candidate directory
    }
  }

  try {
    const dbAsset = await (deps?.getFromDb ?? getMediaAssetFromDb)(filename);
    if (dbAsset) {
      return new NextResponse(new Uint8Array(dbAsset.data), {
        status: 200,
        headers: buildMediaHeaders(contentType, dbAsset.data.byteLength),
      });
    }
  } catch (err) {
    console.error("Media DB fallback read error:", err);
  }

  return notFound("Image not found");
}
