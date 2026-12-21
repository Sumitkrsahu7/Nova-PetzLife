import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  fail,
  serverError,
} from "@/lib/api-response";
import {
  buildAuthResponsePayload,
  generateRefreshToken,
  getAccessExpirationMs,
  getRefreshExpirationMs,
  hashPassword,
  hashRefreshToken,
  signAccessToken,
} from "@/lib/auth";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import { INDIAN_MOBILE_REGEX, verifyMobileOtp } from "@/lib/mobile-otp";
import {
  getSessionLifetimeMs,
  recordSessionLogin,
  setAccessCookie,
  setRefreshCookie,
} from "@/lib/session-activity";
import { pool } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const registerSchema = z.object({
  email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  password: z.string().min(6).max(128),
  firstName: z.string().min(1).max(100),
  lastName: z.string().max(100).optional().default(""),
  phone: z
    .string()
    .regex(
      INDIAN_MOBILE_REGEX,
      "Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9)"
    ),
  otp: z.string().regex(/^\d{6}$/, "6-digit mobile OTP is required"),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "register", 20, 60_000);
  if (!rl.allowed) {
    return fail("Too many registration attempts. Please try again shortly.", 429);
  }
  const conn = await pool.getConnection();
  try {
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        "Invalid registration details",
        parsed.error.flatten().fieldErrors
      );
    }

    const rawEmail = parsed.data.email ? parsed.data.email.trim().toLowerCase() : "";
    const { password, firstName, lastName, phone } = parsed.data;
    const email = rawEmail || `${phone}@mobile.novapetzlife.local`;

    // Verify OTP before checking account existence to prevent unauthenticated enumeration
    const otpCheck = await verifyMobileOtp(phone, "REGISTER", parsed.data.otp, true);
    if (!otpCheck.ok) {
      return badRequest(otpCheck.reason || "Invalid or expired mobile OTP");
    }

    if (rawEmail) {
      const [existing] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM users WHERE LOWER(email) = ?",
        [rawEmail]
      );
      if (existing.length > 0) {
        return fail("An account with this email already exists", 409);
      }
    }

    const [existingPhone] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE phone = ? LIMIT 1",
      [phone]
    );
    if (existingPhone.length > 0) {
      return fail("An account with this mobile number already exists", 409);
    }

    await conn.beginTransaction();
    const passwordHash = await hashPassword(password);

    const [userRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
      [email, passwordHash, firstName.trim(), lastName.trim(), phone || null]
    );
    const userId = userRes.insertId;

    const [roleRows] = await conn.query<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM roles WHERE name = 'ROLE_CUSTOMER' LIMIT 1"
    );
    if (roleRows.length > 0) {
      await conn.execute(
        "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [userId, roleRows[0].id]
      );
    }

    await conn.execute(
      `INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())`,
      [userId, email, phone || null, firstName.trim(), lastName.trim()]
    );

    const roles = ["ROLE_CUSTOMER"];
    const accessToken = await signAccessToken(email, roles);
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(
      Date.now() + getSessionLifetimeMs("CUSTOMER", false)
    );
    const ip = getClientIp(request);

    await conn.execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by_ip)
       VALUES (?, ?, ?, ?)`,
      [userId, tokenHash, expiresAt, ip]
    );

    await conn.commit();

    await recordSessionLogin({
      tokenHash,
      userId,
      portal: "CUSTOMER",
      rememberMe: false,
      expiresAt,
    });

    const response = created(
      buildAuthResponsePayload({
        accessToken,
        refreshToken,
        user: {
          id: userId,
          email,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone || null,
          isActive: true,
          roles,
        },
      }),
      "Registration successful"
    );
    setAccessCookie(
      response,
      "CUSTOMER",
      accessToken,
      Math.floor(getAccessExpirationMs() / 1000)
    );
    setRefreshCookie(response, "CUSTOMER", refreshToken, false);
    return response;
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Registration error:", err);
    return serverError("Registration failed");
  } finally {
    conn.release();
  }
}
