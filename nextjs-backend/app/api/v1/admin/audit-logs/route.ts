import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 200);
    const entityType = sp.get("entityType")?.trim();
    const actionType = sp.get("actionType")?.trim();

    const where: string[] = [];
    const params: unknown[] = [];
    if (entityType && entityType !== "ALL") {
      where.push("UPPER(entity_name) = UPPER(?)");
      params.push(entityType);
    }
    if (actionType && actionType !== "ALL") {
      where.push("UPPER(action) = UPPER(?)");
      params.push(actionType);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total FROM audit_logs ${whereSql}`,
      params
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    return ok(
      {
        content: rows.map((r) => ({
          id: Number(r.id),
          actorEmail: r.changed_by || r.actor_email || r.performed_by || "system",
          action: r.action,
          entityType: r.entity_name || r.entity_type || "",
          entityId: r.entity_id,
          details: r.new_value || r.details || r.description || "",
          ipAddress: r.ip_address || "",
          createdAt: r.created_at,
        })),
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Audit logs fetched"
    );
  } catch (err) {
    console.error("Admin audit logs GET error:", err);
    return serverError("Failed to fetch audit logs");
  }
}
