import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  fail,
  ok,
  serverError,
} from "@/lib/api-response";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { pool, query } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().max(20).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.is_active, u.created_at,
              GROUP_CONCAT(r.name) AS roles
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       WHERE r.name IN ('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')
       GROUP BY u.id
       ORDER BY u.id ASC`
    );

    return ok(
      rows.map((u) => ({
        id: Number(u.id),
        email: u.email,
        firstName: u.first_name,
        lastName: u.last_name,
        phone: u.phone,
        isActive: Boolean(u.is_active),
        roles: String(u.roles || "")
          .split(",")
          .filter(Boolean),
        createdAt: u.created_at,
      })),
      "Admin staff accounts fetched"
    );
  } catch (err) {
    console.error("Admin staff GET error:", err);
    return serverError("Failed to fetch staff accounts");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest("Valid email, 8+ char password, firstName, lastName required");
  }

  const conn = await pool.getConnection();
  try {
    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE LOWER(email) = ?",
      [email]
    );
    if (existing.length > 0) {
      return fail("An account with this email already exists", 409);
    }

    await conn.beginTransaction();
    const pwHash = await hashPassword(parsed.data.password);
    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
      [
        email,
        pwHash,
        parsed.data.firstName.trim(),
        parsed.data.lastName.trim(),
        parsed.data.phone || null,
      ]
    );
    const staffId = res.insertId;

    const [roles] = await conn.query<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM roles WHERE name = 'ROLE_STAFF_ADMIN' LIMIT 1"
    );
    if (roles.length === 0) {
      throw new Error("ROLE_STAFF_ADMIN not found");
    }
    await conn.execute(
      "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
      [staffId, roles[0].id]
    );

    await conn.commit();
    return created(
      {
        id: staffId,
        email,
        firstName: parsed.data.firstName.trim(),
        lastName: parsed.data.lastName.trim(),
        roles: ["ROLE_STAFF_ADMIN"],
        isActive: true,
      },
      "Sub-admin staff account created"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin staff POST error:", err);
    return serverError("Failed to create staff account");
  } finally {
    conn.release();
  }
}
