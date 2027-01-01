import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_VIEW",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 10, 1, 100);

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      "SELECT COUNT(*) AS total FROM inventory_bulk_uploads"
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT id, file_name, uploaded_by, uploaded_at,
              total_records, processed_records, updated_records,
              error_records, total_units_added, status, created_at, updated_at
       FROM inventory_bulk_uploads
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
      [size, page * size]
    );

    return ok(
      {
        content: rows.map((r) => ({
          id: Number(r.id),
          fileName: String(r.file_name),
          uploadedBy: r.uploaded_by ? String(r.uploaded_by) : null,
          uploadedAt: r.uploaded_at,
          totalRecords: Number(r.total_records || 0),
          processedRecords: Number(r.processed_records || 0),
          updatedRecords: Number(r.updated_records || 0),
          errorRecords: Number(r.error_records || 0),
          totalUnitsAdded: Number(r.total_units_added || 0),
          status: String(r.status),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Bulk stock upload history fetched"
    );
  } catch (err) {
    console.error("Bulk upload history GET error:", err);
    return serverError("Failed to fetch bulk stock upload history");
  }
}
