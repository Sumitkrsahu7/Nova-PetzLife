import { NextRequest } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let lastPruneAt = 0;

/**
 * Extract the client IP address safely with an explicit trusted-proxy boundary.
 *
 * When TRUST_PROXY_HEADERS=false, forwarding headers are ignored so untrusted
 * direct clients cannot spoof arbitrary IPs.
 * When behind a trusted reverse proxy (default), Nginx overwrites X-Real-IP
 * and X-Forwarded-For with $remote_addr; if a chain exists, the rightmost hop
 * appended by the edge proxy is used rather than the spoofable leftmost value.
 */
export function getClientIp(request: NextRequest): string {
  if (process.env.TRUST_PROXY_HEADERS === "false") {
    return "direct-client";
  }

  if (process.env.TRUST_X_REAL_IP === "true") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }

  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return "127.0.0.1";
}

function pruneExpired(now: number): void {
  if (now - lastPruneAt < 60_000 && buckets.size < 5000) return;
  lastPruneAt = now;
  for (const [k, b] of buckets.entries()) {
    if (b.resetAt <= now) buckets.delete(k);
  }
}

function checkLocalRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneExpired(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((existing.resetAt - now) / 1000),
    };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function checkRateLimit(
  request: NextRequest,
  keyPrefix: string,
  maxRequests = 30,
  windowMs = 60_000,
  subjectKey?: string,
  subjectOnly = false
): { allowed: boolean; retryAfterSec: number } {
  const ip = getClientIp(request);
  const key = subjectKey
    ? subjectOnly
      ? `${keyPrefix}:${subjectKey}`
      : `${keyPrefix}:${ip}:${subjectKey}`
    : `${keyPrefix}:${ip}`;
  return checkLocalRateLimit(key, maxRequests, windowMs);
}

/**
 * Distributed atomic rate limiter using Redis REST API (e.g. Upstash) when
 * REDIS_REST_URL and REDIS_REST_TOKEN are configured.
 * On Redis error/timeout or when unconfigured, fails safe into the local
 * in-memory limiter so critical auth rate limits are never silently disabled.
 */
export async function checkRateLimitDistributed(
  request: NextRequest,
  keyPrefix: string,
  maxRequests = 30,
  windowMs = 60_000,
  subjectKey?: string,
  subjectOnly = false
): Promise<{ allowed: boolean; retryAfterSec: number; store: "redis" | "memory" }> {
  const ip = getClientIp(request);
  const key = subjectKey
    ? subjectOnly
      ? `rl:${keyPrefix}:${subjectKey}`
      : `rl:${keyPrefix}:${ip}:${subjectKey}`
    : `rl:${keyPrefix}:${ip}`;

  const redisUrl = process.env.REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const redisToken = process.env.REDIS_REST_TOKEN?.trim();

  if (redisUrl && redisToken) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${redisUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redisToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", key],
          ["PEXPIRE", key, String(windowMs), "NX"],
          ["PTTL", key],
        ]),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data?.[0]?.result ?? 0);
        const pttl = Number(data?.[2]?.result ?? windowMs);
        if (count > maxRequests) {
          return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil(pttl / 1000)),
            store: "redis",
          };
        }
        return { allowed: true, retryAfterSec: 0, store: "redis" };
      }
    } catch {
      // Fall through to local limiter — never silently disable rate limiting
    }
  }

  const local = checkLocalRateLimit(key, maxRequests, windowMs);
  return { ...local, store: "memory" };
}
