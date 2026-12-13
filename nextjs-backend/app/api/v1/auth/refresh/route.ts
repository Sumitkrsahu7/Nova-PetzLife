import { NextRequest } from "next/server";
import { badRequest, ok, serverError, unauthorized } from "@/lib/api-response";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getUserByEmailWithRoles,
  hashRefreshToken,
  signAccessToken,
} from "@/lib/auth";
import {
  AuthPortal,
  clearRefreshCookie,
  getRefreshCookieName,
  NORMAL_SESSION_EXPIRY_MS,
  REMEMBER_ME_EXPIRY_MS,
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
  try {
    const body = (await request.json().catch(() => null)) as {
      refreshToken?: string;
      portal?: string;
    } | null;

    const portalHint: AuthPortal =
      body?.portal === "ADMIN" || request.headers.get("x-auth-portal") === "ADMIN"
        ? "ADMIN"
        : "CUSTOMER";

    const rawToken =
      (typeof body?.refreshToken === "string" && body.refreshToken.trim()) ||
      request.cookies.get(getRefreshCookieName(portalHint))?.value ||
      request.cookies.get("nova_cust_rt")?.value ||
      request.cookies.get("nova_admin_rt")?.value ||
      "";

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
      clearRefreshCookie(resp, portalHint);
      return resp;
    }

    const user = await getUserByEmailWithRoles(tokenRow.email);
    if (!user || !user.isActive) {
      return unauthorized("User account is inactive");
    }

    const newRefreshToken = generateRefreshToken();
    const newHash = hashRefreshToken(newRefreshToken);
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";

    // Preliminary expiry; touchSessionOnRefresh preserves rememberMe lifetime
    const tentativeExpiry = new Date(Date.now() + NORMAL_SESSION_EXPIRY_MS);
    const activityCheck = await touchSessionOnRefresh(
      oldHash,
      newHash,
      user.id,
      tentativeExpiry
    );

    if (!activityCheck.ok) {
      await execute(
        `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_by_ip = ? WHERE id = ?`,
        [ip, tokenRow.id]
      );
      const resp = unauthorized(
        activityCheck.reason || "Session expired due to 30 minutes of inactivity"
      );
      clearRefreshCookie(resp, activityCheck.portal);
      return resp;
    }

    const expiresAt = new Date(
      Date.now() +
        (activityCheck.rememberMe
          ? REMEMBER_ME_EXPIRY_MS
          : NORMAL_SESSION_EXPIRY_MS)
    );

    await execute(
      `UPDATE refresh_tokens
       SET revoked_at = NOW(), revoked_by_ip = ?, replaced_by_token_hash = ?
       WHERE id = ?`,
      [ip, newHash, tokenRow.id]
    );

    await execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
       VALUES (?, ?, ?, ?)`,
      [user.id, newHash, expiresAt, ip]
    );

    await execute(
      "UPDATE session_activity SET expires_at = ? WHERE token_hash = ?",
      [expiresAt, newHash]
    );

    const accessToken = await signAccessToken(user.email, user.roles);
    const { passwordHash: _, ...safeUser } = user;

    const response = ok(
      buildAuthResponsePayload({
        accessToken,
        refreshToken: newRefreshToken,
        user: safeUser,
      }),
      "Token refreshed"
    );
    setRefreshCookie(
      response,
      activityCheck.portal,
      newRefreshToken,
      activityCheck.rememberMe
    );
    return response;
  } catch (err) {
    console.error("Refresh token error:", err);
    return serverError("Failed to refresh token");
  }
}
