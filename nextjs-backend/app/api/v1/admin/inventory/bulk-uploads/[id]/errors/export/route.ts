import { NextRequest, NextResponse } from "next/server";
import { badRequest, fail, notFound, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import {
  buildErrorReportCsv,
  buildErrorReportXlsx,
  BulkErrorCode,
} from "@/lib/bulk-stock";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_VIEW",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid upload ID");
  const uploadId = Number(id);
  const format = (request.nextUrl.searchParams.get("format") || "csv").toLowerCase();

  try {
    const header = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM inventory_bulk_uploads WHERE id = ? LIMIT 1",
      [uploadId]
    );
    if (!header) return notFound("Bulk upload record not found");

    const rows = await query<RowDataPacket[]>(
      `SELECT \`row_number\`, sku, uploaded_quantity, error_code, error_message
       FROM inventory_bulk_upload_errors
       WHERE upload_id = ?
       ORDER BY \`row_number\` ASC, id ASC`,
      [uploadId]
    );

    const mapped = rows.map((r) => ({
      rowNumber: Number(r.row_number),
      sku: r.sku ? String(r.sku) : null,
      uploadedQuantity: r.uploaded_quantity ? String(r.uploaded_quantity) : null,
      errorCode: String(r.error_code) as BulkErrorCode,
      errorMessage: String(r.error_message),
    }));

    if (format === "xlsx") {
      const buf = buildErrorReportXlsx(mapped);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="bulk_stock_errors_${uploadId}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const csv = buildErrorReportCsv(mapped);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="bulk_stock_errors_${uploadId}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Bulk upload error export GET error:", err);
    return serverError("Failed to export bulk upload error report");
  }
}
