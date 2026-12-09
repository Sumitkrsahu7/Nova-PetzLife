import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 100);
    const q = sp.get("query")?.trim();

    const where: string[] = [];
    const params: unknown[] = [];
    if (q) {
      const like = `%${q}%`;
      where.push(
        "(c.first_name LIKE ? OR c.last_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)"
      );
      params.push(like, like, like, like);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total FROM customers c ${whereSql}`,
      params
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT c.id, c.user_id, c.email, c.phone, c.first_name, c.last_name, c.is_guest,
              c.created_at, COALESCE(u.is_active, 1) AS is_active
       FROM customers c
       LEFT JOIN users u ON u.id = c.user_id
       ${whereSql}
       ORDER BY c.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    return ok(
      {
        content: rows.map((r) => ({
          id: Number(r.id),
          userId: r.user_id !== null ? Number(r.user_id) : null,
          email: r.email,
          phone: r.phone || "",
          firstName: r.first_name || "",
          lastName: r.last_name || "",
          isGuest: Boolean(r.is_guest),
          isActive: Boolean(r.is_active),
          createdAt: r.created_at,
          addresses: [],
        })),
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Customers fetched"
    );
  } catch (err) {
    console.error("Admin customers GET error:", err);
    return serverError("Failed to fetch customers");
  }
}
