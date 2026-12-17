import type { NextResponse } from "next/server";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export const INACTIVITY_TIMEOUT_MS = 6 * 60 * 60 * 1000; // 6 hours
export const CUSTOMER_DEFAULT_SESSION_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours
export const REMEMBER_ME_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours
export const NORMAL_SESSION_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours

export type AuthPortal = "CUSTOMER" | "ADMIN";

export function getSessionLifetimeMs(
  portal: AuthPortal,
  rememberMe: boolean
): number {
  if (rememberMe) return REMEMBER_ME_EXPIRY_MS;
  return portal === "CUSTOMER"
    ? CUSTOMER_DEFAULT_SESSION_EXPIRY_MS
    : NORMAL_SESSION_EXPIRY_MS;
}

let sessionTableEnsured = false;

export async function ensureSessionActivityTable(): Promise<void> {
  if (sessionTableEnsured) return;
  await execute(`
    CREATE TABLE IF NOT EXISTS session_activity (
      token_hash VARCHAR(64) PRIMARY KEY,
      user_id BIGINT NOT NULL,
      portal VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER',
      remember_me TINYINT(1) NOT NULL DEFAULT 0,
      last_active_at DATETIME NOT NULL,
      expires_at DATETIME NOT NULL,
      INDEX idx_sa_user_portal (user_id, portal)
    )
  `);
  sessionTableEnsured = true;
}

export function getRefreshCookieName(portal: AuthPortal): string {
  return portal === "ADMIN" ? "nova_admin_rt" : "nova_cust_rt";
}

export function getAccessCookieName(portal: AuthPortal): string {
  return portal === "ADMIN" ? "nova_admin_at" : "nova_cust_at";
}

function getCookieSameSite(isProd: boolean): "lax" | "strict" | "none" {
  const configured = process.env.COOKIE_SAME_SITE?.trim().toLowerCase();
  if (configured === "strict" || configured === "lax" || configured === "none") {
    return configured;
  }
  return isProd ? "none" : "lax";
}

export function setAccessCookie(
  response: NextResponse,
  portal: AuthPortal,
  accessToken: string,
  maxAgeSeconds = 900
): void {
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(getAccessCookieName(portal), accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: getCookieSameSite(isProd),
    path: "/api/v1",
    maxAge: maxAgeSeconds,
  });
}

export function clearAccessCookie(response: NextResponse, portal: AuthPortal): void {
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(getAccessCookieName(portal), "", {
    httpOnly: true,
    secure: isProd,
    sameSite: getCookieSameSite(isProd),
    path: "/api/v1",
    maxAge: 0,
  });
}

export function setRefreshCookie(
  response: NextResponse,
  portal: AuthPortal,
  refreshToken: string,
  rememberMe: boolean,
  maxAgeSecondsOverride?: number
): void {
  const isProd = process.env.NODE_ENV === "production";
  const maxAgeSeconds =
    maxAgeSecondsOverride !== undefined
      ? Math.max(1, maxAgeSecondsOverride)
      : portal === "CUSTOMER" || rememberMe
        ? Math.floor(getSessionLifetimeMs(portal, rememberMe) / 1000)
        : undefined;

  response.cookies.set(getRefreshCookieName(portal), refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: getCookieSameSite(isProd),
    path: "/",
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
  });
}

export function clearRefreshCookie(response: NextResponse, portal: AuthPortal): void {
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(getRefreshCookieName(portal), "", {
    httpOnly: true,
    secure: isProd,
    sameSite: getCookieSameSite(isProd),
    path: "/",
    maxAge: 0,
  });
}

export async function recordSessionLogin(params: {
  tokenHash: string;
  userId: number;
  portal: AuthPortal;
  rememberMe: boolean;
  expiresAt: Date;
}): Promise<void> {
  await ensureSessionActivityTable();
  await execute(
    `INSERT INTO session_activity (token_hash, user_id, portal, remember_me, last_active_at, expires_at)
     VALUES (?, ?, ?, ?, NOW(), ?)
     ON DUPLICATE KEY UPDATE last_active_at = NOW(), expires_at = VALUES(expires_at)`,
    [
      params.tokenHash,
      params.userId,
      params.portal,
      params.rememberMe ? 1 : 0,
      params.expiresAt,
    ]
  );
}

export async function touchSessionOnRefresh(
  oldTokenHash: string,
  newTokenHash: string,
  userId: number,
  newExpiresAt: Date
): Promise<{ ok: boolean; rememberMe: boolean; portal: AuthPortal; reason?: string }> {
  await ensureSessionActivityTable();
  const row = await queryOne<
    RowDataPacket & {
      last_active_at: Date;
      remember_me: number;
      portal: string;
    }
  >(
    "SELECT last_active_at, remember_me, portal FROM session_activity WHERE token_hash = ? LIMIT 1",
    [oldTokenHash]
  );

  if (!row) {
    // Legacy refresh token without session_activity row: allow once & track
    await recordSessionLogin({
      tokenHash: newTokenHash,
      userId,
      portal: "CUSTOMER",
      rememberMe: false,
      expiresAt: newExpiresAt,
    });
    return { ok: true, rememberMe: false, portal: "CUSTOMER" };
  }

  const portal: AuthPortal = row.portal === "ADMIN" ? "ADMIN" : "CUSTOMER";
  const rememberMe = Boolean(row.remember_me);

  // Enforce 30-minute inactivity timeout strictly for ADMIN sessions;
  // CUSTOMER storefront sessions use sliding expiration without abrupt idle logouts.
  if (portal === "ADMIN") {
    const lastActiveMs = new Date(row.last_active_at).getTime();
    if (Date.now() - lastActiveMs > INACTIVITY_TIMEOUT_MS) {
      await execute("DELETE FROM session_activity WHERE token_hash = ?", [oldTokenHash]);
      return {
        ok: false,
        rememberMe,
        portal,
        reason: "Session expired after 6 hours",
      };
    }
  }

  // Preserve the original absolute session expiry (6 hours from initial login)
  await execute("DELETE FROM session_activity WHERE token_hash = ?", [oldTokenHash]);
  await recordSessionLogin({
    tokenHash: newTokenHash,
    userId,
    portal,
    rememberMe,
    expiresAt: newExpiresAt,
  });

  return { ok: true, rememberMe, portal };
}

export async function pingUserActivity(
  userId: number,
  portal: AuthPortal
): Promise<void> {
  await ensureSessionActivityTable();
  await execute(
    `UPDATE session_activity
     SET last_active_at = NOW()
     WHERE user_id = ? AND portal = ? AND expires_at > NOW()`,
    [userId, portal]
  );
}
