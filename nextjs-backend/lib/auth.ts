import bcrypt from "bcrypt";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { query } from "./db";
import type { RowDataPacket } from "mysql2/promise";

export interface AuthUser {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  roles: string[];
  permissions?: string[];
}

export interface JwtPayload {
  sub: string;
  roles: string[];
  iat?: number;
  exp?: number;
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error(
      "JWT_SECRET is not configured or shorter than 32 characters"
    );
  }
  return new TextEncoder().encode(secret);
}

export function getAccessExpirationMs(): number {
  return Number(process.env.JWT_EXPIRATION_MS || 900000);
}

export function getRefreshExpirationMs(): number {
  return Number(process.env.JWT_REFRESH_EXPIRATION_MS || 604800000);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function signAccessToken(
  email: string,
  roles: string[],
  maxLifetimeMs?: number
): Promise<string> {
  const secret = getJwtSecret();
  const effectiveMs =
    maxLifetimeMs !== undefined
      ? Math.max(1000, Math.min(getAccessExpirationMs(), maxLifetimeMs))
      : getAccessExpirationMs();
  const expirationSeconds = Math.floor(effectiveMs / 1000);

  return new SignJWT({ roles })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(email)
    .setIssuedAt()
    .setExpirationTime(`${expirationSeconds}s`)
    .sign(secret);
}

export async function verifyAccessToken(
  token: string
): Promise<JwtPayload | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });
    if (!payload.sub) return null;
    const roles = Array.isArray(payload.roles)
      ? payload.roles.map(String)
      : [];
    return {
      sub: payload.sub,
      roles,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(request: NextRequest): string | null {
  const auth = request.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const portal = request.headers.get("x-auth-portal");
  if (portal === "ADMIN") {
    return request.cookies.get("nova_admin_at")?.value || null;
  }
  return (
    request.cookies.get("nova_cust_at")?.value ||
    request.cookies.get("nova_admin_at")?.value ||
    null
  );
}

interface UserRow extends RowDataPacket {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  is_active: number;
  role_name: string | null;
}

export async function getUserByEmailWithRoles(
  email: string
): Promise<(AuthUser & { passwordHash: string }) | null> {
  const rows = await query<(UserRow & { password_hash: string })[]>(
    `SELECT u.id, u.email, u.password_hash, u.first_name, u.last_name, u.phone, u.is_active, r.name AS role_name
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE LOWER(u.email) = LOWER(?)`,
    [email]
  );
  return mapUserRowsWithPermissions(rows);
}

export async function getUserByPhoneWithRoles(
  phone: string
): Promise<(AuthUser & { passwordHash: string }) | null> {
  const digits = phone.replace(/^\+91/, "").trim();
  const rows = await query<(UserRow & { password_hash: string })[]>(
    `SELECT u.id, u.email, u.password_hash, u.first_name, u.last_name, u.phone, u.is_active, r.name AS role_name
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.phone = ?`,
    [digits]
  );
  return mapUserRowsWithPermissions(rows);
}

async function mapUserRowsWithPermissions(
  rows: (UserRow & { password_hash: string })[]
): Promise<(AuthUser & { passwordHash: string }) | null> {

  if (rows.length === 0) return null;

  const first = rows[0];
  const roles = Array.from(
    new Set(rows.map((r) => r.role_name).filter((r): r is string => Boolean(r)))
  );

  let permissions: string[] = [];
  if (roles.some((r) => r === "ROLE_SUPER_ADMIN" || r === "ROLE_STAFF_ADMIN")) {
    const permRows = await query<(RowDataPacket & { name: string })[]>(
      `SELECT p.name
       FROM user_permissions up
       INNER JOIN permissions p ON p.id = up.permission_id
       WHERE up.user_id = ?`,
      [Number(first.id)]
    );
    permissions = Array.from(new Set(permRows.map((p) => p.name).filter(Boolean)));
  }

  return {
    id: Number(first.id),
    email: first.email,
    passwordHash: first.password_hash,
    firstName: first.first_name,
    lastName: first.last_name,
    phone: first.phone,
    isActive: Boolean(first.is_active),
    roles,
    permissions,
  };
}

export async function getAuthUser(
  request: NextRequest
): Promise<AuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const payload = await verifyAccessToken(token);
  if (!payload) return null;

  const user = await getUserByEmailWithRoles(payload.sub);
  if (!user || !user.isActive) return null;

  const { passwordHash: _, ...safeUser } = user;
  return safeUser;
}

const ADMIN_ROLES = new Set(["ROLE_SUPER_ADMIN", "ROLE_STAFF_ADMIN"]);

export function isAdminUser(user: AuthUser | null): boolean {
  if (!user || !user.isActive) return false;
  return user.roles.some((r) => ADMIN_ROLES.has(r));
}

export async function requireAdmin(
  request: NextRequest
): Promise<
  | { ok: true; user: AuthUser }
  | { ok: false; status: 401 | 403; message: string }
> {
  const user = await getAuthUser(request);
  if (!user) {
    return { ok: false, status: 401, message: "Authentication required" };
  }
  if (!isAdminUser(user)) {
    return { ok: false, status: 403, message: "Admin privileges required" };
  }
  return { ok: true, user };
}

export function hasAnyPermission(
  user: AuthUser | null,
  required: string | string[]
): boolean {
  if (!user || !user.isActive) return false;
  if (user.roles.includes("ROLE_SUPER_ADMIN")) return true;
  if (!user.roles.includes("ROLE_STAFF_ADMIN")) return false;
  const list = Array.isArray(required) ? required : [required];
  const userPerms = new Set(user.permissions || []);
  return list.some((p) => userPerms.has(p));
}

export async function requireAdminPermission(
  request: NextRequest,
  required: string | string[]
): Promise<
  | { ok: true; user: AuthUser }
  | { ok: false; status: 401 | 403; message: string }
> {
  const adminCheck = await requireAdmin(request);
  if (!adminCheck.ok) return adminCheck;
  if (!hasAnyPermission(adminCheck.user, required)) {
    return {
      ok: false,
      status: 403,
      message: "You do not have permission to perform this action",
    };
  }
  return { ok: true, user: adminCheck.user };
}

export async function requireSuperAdmin(
  request: NextRequest
): Promise<
  | { ok: true; user: AuthUser }
  | { ok: false; status: 401 | 403; message: string }
> {
  const user = await getAuthUser(request);
  if (!user) {
    return { ok: false, status: 401, message: "Authentication required" };
  }
  if (!user.roles.includes("ROLE_SUPER_ADMIN")) {
    return {
      ok: false,
      status: 403,
      message: "Super Admin privileges required",
    };
  }
  return { ok: true, user };
}

export function buildAuthResponsePayload(params: {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
}) {
  const { accessToken, user } = params;
  return {
    token: accessToken,
    accessToken,
    tokenType: "Bearer",
    expiresIn: Math.floor(getAccessExpirationMs() / 1000),
    userId: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    roles: user.roles,
    permissions: user.permissions ?? [],
    user,
  };
}
