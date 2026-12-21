import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  fail,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getAccessExpirationMs,
  getUserByEmailWithRoles,
  getUserByPhoneWithRoles,
  hashRefreshToken,
  signAccessToken,
  verifyPassword,
} from "@/lib/auth";
import {
  AuthPortal,
  getSessionLifetimeMs,
  recordSessionLogin,
  setAccessCookie,
  setRefreshCookie,
} from "@/lib/session-activity";
import { execute } from "@/lib/db";

const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6V5N8n9w8xG5zF8K5vH5P5X5N5N5N5u";

const loginSchema = z.object({
  email: z.string().min(1).max(150),
  password: z.string().min(1).max(128),
  rememberMe: z.boolean().optional().default(false),
  portal: z.enum(["CUSTOMER", "ADMIN"]).optional().default("CUSTOMER"),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "login", 30, 60_000);
  if (!rl.allowed) {
    return fail("Too many login attempts. Please try again shortly.", 429);
  }
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid email and password are required");
    }

    const { email, password, rememberMe, portal } = parsed.data;
    const identifier = email.trim();
    const accountRl = await checkRateLimitDistributed(
      request,
      "login-account",
      15,
      60_000,
      identifier.toLowerCase(),
      true
    );
    if (!accountRl.allowed) {
      return fail("Too many login attempts for this account. Please try again shortly.", 429);
    }

    const isPhone = /^(\+91)?[6-9]\d{9}$/.test(identifier);
    const user = isPhone
      ? await getUserByPhoneWithRoles(identifier)
      : await getUserByEmailWithRoles(identifier);
    if (!user || !user.isActive) {
      await verifyPassword(password, DUMMY_BCRYPT_HASH).catch(() => false);
      return unauthorized("Invalid email/mobile number or password");
    }

    const passwordMatches = await verifyPassword(password, user.passwordHash);
    if (!passwordMatches) {
      return unauthorized("Invalid email/mobile number or password");
    }

    const authPortal: AuthPortal = portal === "ADMIN" ? "ADMIN" : "CUSTOMER";
    if (
      authPortal === "ADMIN" &&
      !user.roles.some((r) => r === "ROLE_SUPER_ADMIN" || r === "ROLE_STAFF_ADMIN")
    ) {
      return fail("Admin privileges are required to sign in to the admin portal", 403);
    }
    const accessToken = await signAccessToken(
      user.email,
      user.roles,
      undefined,
      user.tokenVersion ?? 1
    );
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const lifetimeMs = getSessionLifetimeMs(authPortal, rememberMe);
    const expiresAt = new Date(Date.now() + lifetimeMs);
    const ip = getClientIp(request);

    await execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
       VALUES (?, ?, ?, ?)`,
      [user.id, tokenHash, expiresAt, ip]
    );

    await recordSessionLogin({
      tokenHash,
      userId: user.id,
      portal: authPortal,
      rememberMe,
      expiresAt,
    });

    const { passwordHash: _, ...safeUser } = user;
    const response = ok(
      {
        ...buildAuthResponsePayload({
          accessToken,
          refreshToken,
          user: safeUser,
        }),
        rememberMe,
      },
      "Login successful"
    );
    setAccessCookie(
      response,
      authPortal,
      accessToken,
      Math.floor(getAccessExpirationMs() / 1000)
    );
    setRefreshCookie(response, authPortal, refreshToken, rememberMe);
    return response;
  } catch (err) {
    console.error("Login error:", err);
    return serverError("Login failed");
  }
}
