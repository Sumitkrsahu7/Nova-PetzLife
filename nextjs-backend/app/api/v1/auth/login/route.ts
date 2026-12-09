import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  fail,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getRefreshExpirationMs,
  getUserByEmailWithRoles,
  hashRefreshToken,
  signAccessToken,
  verifyPassword,
} from "@/lib/auth";
import { execute } from "@/lib/db";

const loginSchema = z.object({
  email: z.string().email().max(150),
  password: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, "login", 30, 60_000);
  if (!rl.allowed) {
    return fail("Too many login attempts. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid email and password are required");
    }

    const { email, password } = parsed.data;
    const user = await getUserByEmailWithRoles(email.trim());
    if (!user || !user.isActive) {
      return unauthorized("Invalid email or password");
    }

    const passwordMatches = await verifyPassword(password, user.passwordHash);
    if (!passwordMatches) {
      return unauthorized("Invalid email or password");
    }

    const accessToken = await signAccessToken(user.email, user.roles);
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + getRefreshExpirationMs());
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";

    await execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
       VALUES (?, ?, ?, ?)`,
      [user.id, tokenHash, expiresAt, ip]
    );

    const { passwordHash: _, ...safeUser } = user;
    return ok(
      buildAuthResponsePayload({
        accessToken,
        refreshToken,
        user: safeUser,
      }),
      "Login successful"
    );
  } catch (err) {
    console.error("Login error:", err);
    return serverError("Login failed");
  }
}
