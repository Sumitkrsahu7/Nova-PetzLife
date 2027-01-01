import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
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

  try {
    const header = await queryOne<RowDataPacket>(
      `SELECT id, file_name, uploaded_by, uploaded_at,
              total_records, processed_records, updated_records,
              error_records, total_units_added, status, created_at, updated_at
       FROM inventory_bulk_uploads
       WHERE id = ? LIMIT 1`,
      [uploadId]
    );
    if (!header) return notFound("Bulk upload record not found");

    const errors = await query<RowDataPacket[]>(
      `SELECT id, upload_id, \`row_number\`, sku, uploaded_quantity, error_code, error_message, created_at
       FROM inventory_bulk_upload_errors
       WHERE upload_id = ?
       ORDER BY \`row_number\` ASC, id ASC`,
      [uploadId]
    );

    return ok(
      {
        id: Number(header.id),
        fileName: String(header.file_name),
        uploadedBy: header.uploaded_by ? String(header.uploaded_by) : null,
        uploadedAt: header.uploaded_at,
        totalRecords: Number(header.total_records || 0),
        processedRecords: Number(header.processed_records || 0),
        updatedRecords: Number(header.updated_records || 0),
        errorRecords: Number(header.error_records || 0),
        totalUnitsAdded: Number(header.total_units_added || 0),
        status: String(header.status),
        errors: errors.map((e) => ({
          id: Number(e.id),
          rowNumber: Number(e.row_number),
          sku: e.sku ? String(e.sku) : null,
          uploadedQuantity: e.uploaded_quantity ? String(e.uploaded_quantity) : null,
          errorCode: String(e.error_code),
          errorMessage: String(e.error_message),
          createdAt: e.created_at,
        })),
      },
      "Bulk upload details fetched"
    );
  } catch (err) {
    console.error("Bulk upload details GET error:", err);
    return serverError("Failed to fetch bulk upload details");
  }
}
