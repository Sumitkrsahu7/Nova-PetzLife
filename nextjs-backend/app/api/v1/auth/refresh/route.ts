import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError, unauthorized } from "@/lib/api-response";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getRefreshExpirationMs,
  getUserByEmailWithRoles,
  hashRefreshToken,
  signAccessToken,
} from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

interface RefreshRow extends RowDataPacket {
  id: number;
  user_id: number;
  email: string;
  expires_at: Date;
  revoked_at: Date | null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Refresh token is required");
    }

    const oldHash = hashRefreshToken(parsed.data.refreshToken);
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
      return unauthorized("Invalid or expired refresh token");
    }

    const user = await getUserByEmailWithRoles(tokenRow.email);
    if (!user || !user.isActive) {
      return unauthorized("User account is inactive");
    }

    const newRefreshToken = generateRefreshToken();
    const newHash = hashRefreshToken(newRefreshToken);
    const expiresAt = new Date(Date.now() + getRefreshExpirationMs());
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";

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

    const accessToken = await signAccessToken(user.email, user.roles);
    const { passwordHash: _, ...safeUser } = user;

    return ok(
      buildAuthResponsePayload({
        accessToken,
        refreshToken: newRefreshToken,
        user: safeUser,
      }),
      "Token refreshed"
    );
  } catch (err) {
    console.error("Refresh token error:", err);
    return serverError("Failed to refresh token");
  }
}
