import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { hashRefreshToken } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const refreshToken =
      body && typeof body.refreshToken === "string" ? body.refreshToken : null;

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
    }

    return ok(null, "Logged out successfully");
  } catch (err) {
    console.error("Logout error:", err);
    return serverError("Logout failed");
  }
}
