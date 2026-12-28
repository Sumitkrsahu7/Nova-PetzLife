import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 10, 1, 100);
    const q = sp.get("query")?.trim();
    const species = sp.get("species")?.trim();

    const where: string[] = [];
    const params: unknown[] = [];
    if (q) {
      const like = `%${escapeLikePattern(q)}%`;
      where.push(
        "(p.pet_name LIKE ? ESCAPE '\\\\' OR c.first_name LIKE ? ESCAPE '\\\\' OR c.last_name LIKE ? ESCAPE '\\\\' OR c.email LIKE ? ESCAPE '\\\\' OR c.phone LIKE ? ESCAPE '\\\\')"
      );
      params.push(like, like, like, like, like);
    }
    if (species && species !== "ALL") {
      where.push("UPPER(p.pet_type) = UPPER(?)");
      params.push(species);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total
       FROM pet_profiles p
       LEFT JOIN customers c ON c.id = p.customer_id
       ${whereSql}`,
      params
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT p.*, c.first_name, c.last_name, c.email AS owner_email, c.phone AS owner_phone
       FROM pet_profiles p
       LEFT JOIN customers c ON c.id = p.customer_id
       ${whereSql}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    return ok(
      {
        content: rows.map((r) => {
          const feedback =
            typeof r.admin_feedback === "string" && r.admin_feedback.trim().length > 0
              ? r.admin_feedback
              : null;
          return {
            id: Number(r.id),
            petName: r.pet_name,
            petType: r.pet_type,
            breed: r.breed,
            dateOfBirth: r.date_of_birth,
            lifeStage: r.life_stage,
            createdAt: r.created_at,
            customerId: Number(r.customer_id),
            ownerName:
              `${r.first_name || ""} ${r.last_name || ""}`.trim() || "Customer",
            ownerEmail: r.owner_email,
            ownerPhone: r.owner_phone,
            hasFeedback: Boolean(feedback),
            adminFeedback: feedback,
            adminFeedbackUpdatedAt: r.admin_feedback_updated_at,
          };
        }),
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Registered pets fetched"
    );
  } catch (err) {
    console.error("Admin pets GET error:", err);
    return serverError("Failed to fetch registered pets");
  }
}
