import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { hashRefreshToken } from "@/lib/auth";
import {
  AuthPortal,
  clearRefreshCookie,
  getRefreshCookieName,
} from "@/lib/session-activity";
import { execute } from "@/lib/db";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      refreshToken?: string;
      portal?: string;
    } | null;

    const portal: AuthPortal =
      body?.portal === "ADMIN" || request.headers.get("x-auth-portal") === "ADMIN"
        ? "ADMIN"
        : "CUSTOMER";

    const refreshToken =
      (typeof body?.refreshToken === "string" && body.refreshToken) ||
      request.cookies.get(getRefreshCookieName(portal))?.value ||
      null;

    if (refreshToken) {
      const tokenHash = hashRefreshToken(refreshToken);
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "127.0.0.1";
      await execute(
        `UPDATE refresh_tokens
         SET revoked_at = NOW(), revoked_by_ip = ?
         WHERE token_hash = ? AND revoked_at IS NULL`,
        [ip, tokenHash]
      );
      await execute("DELETE FROM session_activity WHERE token_hash = ?", [
        tokenHash,
      ]).catch(() => {});
    }

    const response = ok(null, "Logged out successfully");
    clearRefreshCookie(response, portal);
    return response;
  } catch (err) {
    console.error("Logout error:", err);
    return serverError("Logout failed");
  }
}
