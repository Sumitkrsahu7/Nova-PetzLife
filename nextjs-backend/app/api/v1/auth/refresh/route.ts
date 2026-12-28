import { NextRequest } from "next/server";
import { badRequest, fail, ok, serverError, unauthorized } from "@/lib/api-response";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getAccessExpirationMs,
  getUserByEmailWithRoles,
  hashRefreshToken,
  isAdminUser,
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
import { execute, pool } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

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
    // Strictly isolate refresh cookies by portal so an Admin session never leaks into Customer (or vice-versa)
    const cookieToken =
      request.cookies.get(getRefreshCookieName(portalHint))?.value || "";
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
    const conn = await pool.getConnection();
    let tokenRow: RefreshRow | undefined;
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query<RefreshRow[]>(
        `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.email
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = ?
         LIMIT 1
         FOR UPDATE`,
        [oldHash]
      );
      tokenRow = rows[0];

      if (tokenRow && tokenRow.revoked_at !== null) {
        const revokedAgeMs = Date.now() - new Date(tokenRow.revoked_at).getTime();
        if (revokedAgeMs > 5000) {
          // Reuse outside 5s concurrent-tab grace window indicates token theft: revoke active sessions
          const ip = getClientIp(request);
          await conn.execute(
            `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE user_id = ? AND revoked_at IS NULL`,
            [ip, tokenRow.user_id]
          );
          await conn.execute("DELETE FROM session_activity WHERE user_id = ?", [
            tokenRow.user_id,
          ]).catch(() => {});
          await conn.execute(
            `INSERT INTO user_token_revocations (user_id, token_version)
             VALUES (?, 2)
             ON DUPLICATE KEY UPDATE token_version = token_version + 1`,
            [tokenRow.user_id]
          ).catch(() => {});
        }
        await conn.commit();
        const resp = unauthorized("Invalid or expired refresh token");
        clearAccessCookie(resp, portalHint);
        clearRefreshCookie(resp, portalHint);
        return resp;
      }

      if (
        !tokenRow ||
        new Date(tokenRow.expires_at).getTime() <= Date.now()
      ) {
        await conn.commit();
        const resp = unauthorized("Invalid or expired refresh token");
        clearAccessCookie(resp, portalHint);
        clearRefreshCookie(resp, portalHint);
        return resp;
      }

      const ip = getClientIp(request);
      const newRefreshToken = generateRefreshToken();
      const newHash = hashRefreshToken(newRefreshToken);
      const absoluteExpiresAt = new Date(tokenRow.expires_at);
      const remainingMs = absoluteExpiresAt.getTime() - Date.now();

      const [revRes] = await conn.execute<ResultSetHeader>(
        `UPDATE refresh_tokens
         SET revoked_at = NOW(), revoked_by_ip = ?, replaced_by_token_hash = ?
         WHERE id = ? AND revoked_at IS NULL`,
        [ip, newHash, tokenRow.id]
      );
      if (!revRes?.affectedRows) {
        await conn.rollback();
        const resp = unauthorized("Invalid or expired refresh token");
        clearAccessCookie(resp, portalHint);
        clearRefreshCookie(resp, portalHint);
        return resp;
      }

      await conn.execute(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
         VALUES (?, ?, ?, ?)`,
        [tokenRow.user_id, newHash, absoluteExpiresAt, ip]
      );
      await conn.commit();

      const user = await getUserByEmailWithRoles(tokenRow.email);
      if (!user || !user.isActive) {
        return unauthorized("User account is inactive");
      }

      const activityCheck = await touchSessionOnRefresh(
        oldHash,
        newHash,
        user.id,
        absoluteExpiresAt
      );

      if (!activityCheck.ok) {
        await execute(
          `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE token_hash = ?`,
          [ip, newHash]
        );
        const resp = unauthorized(
          activityCheck.reason || "Session expired. Please sign in again."
        );
        clearAccessCookie(resp, activityCheck.portal);
        clearRefreshCookie(resp, activityCheck.portal);
        return resp;
      }

      if (activityCheck.portal !== portalHint) {
        await execute(
          `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE token_hash = ?`,
          [ip, newHash]
        );
        const resp = unauthorized("Session portal mismatch");
        clearAccessCookie(resp, portalHint);
        clearRefreshCookie(resp, portalHint);
        return resp;
      }

      if (portalHint === "ADMIN" && !isAdminUser(user)) {
        await execute(
          `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE token_hash = ?`,
          [ip, newHash]
        );
        const resp = fail("Admin access required", 403);
        clearAccessCookie(resp, "ADMIN");
        clearRefreshCookie(resp, "ADMIN");
        return resp;
      }

      const accessMaxMs = Math.min(getAccessExpirationMs(), remainingMs);
      const accessToken = await signAccessToken(
        user.email,
        user.roles,
        accessMaxMs,
        user.tokenVersion ?? 1
      );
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
    } catch (txErr) {
      await conn.rollback().catch(() => {});
      throw txErr;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("Refresh token error:", err);
    return serverError("Failed to refresh token");
  }
}
