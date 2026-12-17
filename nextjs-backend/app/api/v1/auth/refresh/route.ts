import { NextRequest } from "next/server";
import { badRequest, fail, ok, serverError, unauthorized } from "@/lib/api-response";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getAccessExpirationMs,
  getUserByEmailWithRoles,
  hashRefreshToken,
  signAccessToken,
} from "@/lib/auth";
import {
  AuthPortal,
  clearAccessCookie,
  clearRefreshCookie,
  getRefreshCookieName,
  getSessionLifetimeMs,
  NORMAL_SESSION_EXPIRY_MS,
  setAccessCookie,
  setRefreshCookie,
  touchSessionOnRefresh,
} from "@/lib/session-activity";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface RefreshRow extends RowDataPacket {
  id: number;
  user_id: number;
  email: string;
  expires_at: Date;
  revoked_at: Date | null;
}

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "auth-refresh", 30, 60_000);
  if (!rl.allowed) {
    return fail("Too many token refresh requests. Please wait.", 429);
  }
  try {
    const body = (await request.json().catch(() => null)) as {
      refreshToken?: string;
      portal?: string;
    } | null;

    const portalHint: AuthPortal =
      body?.portal === "ADMIN" || request.headers.get("x-auth-portal") === "ADMIN"
        ? "ADMIN"
        : "CUSTOMER";

    const bodyToken =
      typeof body?.refreshToken === "string" ? body.refreshToken.trim() : "";
    const cookieToken =
      request.cookies.get(getRefreshCookieName(portalHint))?.value ||
      request.cookies.get("nova_cust_rt")?.value ||
      request.cookies.get("nova_admin_rt")?.value ||
      "";
    const rawToken = bodyToken || cookieToken;

    if (!bodyToken && cookieToken) {
      if (request.headers.get("x-requested-with") !== "XMLHttpRequest") {
        return fail("CSRF protection header required", 403);
      }
    }

    if (rawToken.length < 10) {
      return badRequest("Refresh token is required");
    }

    const oldHash = hashRefreshToken(rawToken);
    const tokenRow = await queryOne<RefreshRow>(
      `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.email
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = ?
       LIMIT 1`,
      [oldHash]
    );

    if (
      !tokenRow ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      const resp = unauthorized("Invalid or expired refresh token");
      clearAccessCookie(resp, portalHint);
      clearRefreshCookie(resp, portalHint);
      return resp;
    }

    const user = await getUserByEmailWithRoles(tokenRow.email);
    if (!user || !user.isActive) {
      return unauthorized("User account is inactive");
    }

    const newRefreshToken = generateRefreshToken();
    const newHash = hashRefreshToken(newRefreshToken);
    const ip = getClientIp(request);

    // Preserve the original absolute 6-hour session expiry from initial login
    const absoluteExpiresAt = new Date(tokenRow.expires_at);
    const remainingMs = absoluteExpiresAt.getTime() - Date.now();
    if (remainingMs <= 0) {
      const resp = unauthorized("Session expired. Please sign in again.");
      clearAccessCookie(resp, portalHint);
      clearRefreshCookie(resp, portalHint);
      return resp;
    }

    const activityCheck = await touchSessionOnRefresh(
      oldHash,
      newHash,
      user.id,
      absoluteExpiresAt
    );

    if (!activityCheck.ok) {
      await execute(
        `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE id = ?`,
        [ip, tokenRow.id]
      );
      const resp = unauthorized(
        activityCheck.reason || "Session expired. Please sign in again."
      );
      clearAccessCookie(resp, activityCheck.portal);
      clearRefreshCookie(resp, activityCheck.portal);
      return resp;
    }

    await execute(
      `UPDATE refresh_tokens
       SET revoked_at = NOW(), revoked_by_ip = ?, replaced_by_token_hash = ?
       WHERE id = ?`,
      [ip, newHash, tokenRow.id]
    );

    await execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
       VALUES (?, ?, ?, ?)`,
      [user.id, newHash, absoluteExpiresAt, ip]
    );

    const accessMaxMs = Math.min(getAccessExpirationMs(), remainingMs);
    const accessToken = await signAccessToken(user.email, user.roles, accessMaxMs);
    const { passwordHash: _, ...safeUser } = user;

    const response = ok(
      buildAuthResponsePayload({
        accessToken,
        refreshToken: newRefreshToken,
        user: safeUser,
      }),
      "Token refreshed"
    );
    setAccessCookie(
      response,
      activityCheck.portal,
      accessToken,
      Math.max(1, Math.floor(accessMaxMs / 1000))
    );
    setRefreshCookie(
      response,
      activityCheck.portal,
      newRefreshToken,
      activityCheck.rememberMe,
      Math.max(1, Math.floor(remainingMs / 1000))
    );
    return response;
  } catch (err) {
    console.error("Refresh token error:", err);
    return serverError("Failed to refresh token");
  }
}
