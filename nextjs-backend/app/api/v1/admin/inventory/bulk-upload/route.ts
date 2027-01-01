import crypto from "crypto";
import { NextRequest } from "next/server";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import {
  BulkRowError,
  BulkUploadStatus,
  calculateAdditiveStock,
  MAX_BULK_FILE_BYTES,
  parseBulkStockBuffer,
  validateBulkRows,
} from "@/lib/bulk-stock";
import { execute, pool, queryOne } from "@/lib/db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return badRequest("Invalid multipart form upload.");
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || !(fileEntry instanceof File)) {
    return badRequest("Please select an .xlsx, .xls, or .csv file to upload.");
  }

  if (fileEntry.size <= 0) {
    return badRequest("The uploaded file is empty.");
  }

  if (fileEntry.size > MAX_BULK_FILE_BYTES) {
    return badRequest(
      `File size exceeds the maximum limit of ${MAX_BULK_FILE_BYTES / (1024 * 1024)} MB.`
    );
  }

  const customFileName = String(formData.get("fileName") || "").trim();
  const rawFileName = (customFileName || fileEntry.name || "stock_update.xlsx")
    .replace(/[\r\n]/g, "")
    .slice(0, 255);

  const idempotencyKeyRaw =
    String(
      formData.get("idempotencyKey") ||
        request.headers.get("x-idempotency-key") ||
        ""
    ).trim() || null;
  const idempotencyKey = idempotencyKeyRaw
    ? idempotencyKeyRaw.slice(0, 64)
    : null;

  const buffer = Buffer.from(await fileEntry.arrayBuffer());
  const fileSha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  // 1. Parse and filter out empty/whitespace/trailing formatted rows
  const parsedFile = parseBulkStockBuffer(buffer, fileEntry.name || rawFileName);
  if (!parsedFile.ok) {
    return badRequest(parsedFile.error);
  }

  // 2. Prevent duplicate submission with the same idempotency key
  if (idempotencyKey) {
    try {
      const existing = await queryOne<RowDataPacket & { id: number; status: string }>(
        "SELECT id, status FROM inventory_bulk_uploads WHERE idempotency_key = ? LIMIT 1",
        [idempotencyKey]
      );
      if (existing) {
        return fail(
          `This upload request was already submitted (Upload ID: ${existing.id}, Status: ${existing.status}).`,
          409
        );
      }
    } catch (err) {
      console.error("Bulk upload idempotency check error:", err);
      return serverError(
        "Bulk upload history tables are unavailable. Please verify database migrations."
      );
    }
  }

  // 3. Validate all non-empty rows (trim SKU, duplicate SKU in file, strict positive int qty)
  const { validRows, errors: rowErrors } = validateBulkRows(parsedFile.rows);
  const allErrors: BulkRowError[] = [...rowErrors];

  let uploadId = 0;
  try {
    const createRes = await execute(
      `INSERT INTO inventory_bulk_uploads (
        file_name, uploaded_by, idempotency_key, file_sha256,
        uploaded_at, total_records, processed_records, updated_records,
        error_records, total_units_added, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, NOW(), ?, 0, 0, 0, 0, 'PROCESSING', NOW(), NOW())`,
      [rawFileName, auth.user.email, idempotencyKey, fileSha256, parsedFile.totalRecords]
    );
    uploadId = createRes.insertId;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "ER_DUP_ENTRY") {
      return fail("Duplicate upload submission detected. Please wait and check Upload History.", 409);
    }
    console.error("Bulk upload header insert error:", err);
    return serverError("Failed to initialize bulk stock upload record.");
  }

  const conn = await pool.getConnection();
  let updatedRecords = 0;
  let totalUnitsAdded = 0;
  const updatedItems: Array<{
    rowNumber: number;
    sku: string;
    productName: string;
    variantName: string | null;
    previousAvailable: number;
    quantityAdded: number;
    newAvailable: number;
  }> = [];

  try {
    await conn.beginTransaction();

    for (const row of validRows) {
      const [varRows] = await conn.query<
        (RowDataPacket & {
          variant_id: number;
          product_id: number;
          sku: string;
          variant_name: string;
          variant_active: number;
          product_name: string;
          product_active: number;
          product_archived: number;
        })[]
      >(
        `SELECT pv.id AS variant_id, pv.product_id, pv.sku, pv.variant_name,
                pv.is_active AS variant_active,
                p.name AS product_name, p.is_active AS product_active,
                COALESCE(p.is_archived, 0) AS product_archived
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE UPPER(pv.sku) = ?`,
        [row.normalizedSku]
      );

      const [prodRows] = await conn.query<
        (RowDataPacket & {
          product_id: number;
          sku: string;
          product_name: string;
          product_active: number;
          product_archived: number;
          variant_count: number;
        })[]
      >(
        `SELECT p.id AS product_id, p.sku, p.name AS product_name,
                p.is_active AS product_active,
                COALESCE(p.is_archived, 0) AS product_archived,
                (SELECT COUNT(*) FROM product_variants pv2 WHERE pv2.product_id = p.id) AS variant_count
         FROM products p
         WHERE UPPER(p.sku) = ?`,
        [row.normalizedSku]
      );

      // Ambiguous SKU across tables or multiple matches
      if (varRows.length > 1 || prodRows.length > 1 || (varRows.length > 0 && prodRows.length > 0)) {
        allErrors.push({
          rowNumber: row.rowNumber,
          sku: row.sku,
          uploadedQuantity: String(row.quantityToAdd),
          errorCode: "DUPLICATE_SKU",
          errorMessage: `SKU "${row.sku}" matches multiple product/variant records and cannot be updated safely.`,
        });
        continue;
      }

      if (varRows.length === 0 && prodRows.length === 0) {
        allErrors.push({
          rowNumber: row.rowNumber,
          sku: row.sku,
          uploadedQuantity: String(row.quantityToAdd),
          errorCode: "SKU_NOT_FOUND",
          errorMessage: `No product or variant found with SKU "${row.sku}".`,
        });
        continue;
      }

      let targetProductId: number;
      let targetVariantId: number | null = null;
      let productName = "";
      let variantName: string | null = null;

      if (varRows.length === 1) {
        const vr = varRows[0];
        if (Number(vr.product_archived) === 1 || Number(vr.product_active) !== 1 || Number(vr.variant_active) !== 1) {
          allErrors.push({
            rowNumber: row.rowNumber,
            sku: row.sku,
            uploadedQuantity: String(row.quantityToAdd),
            errorCode: "PRODUCT_INACTIVE",
            errorMessage: `Variant "${row.sku}" or its parent product is inactive or archived.`,
          });
          continue;
        }
        targetProductId = Number(vr.product_id);
        targetVariantId = Number(vr.variant_id);
        productName = String(vr.product_name);
        variantName = String(vr.variant_name);
      } else {
        const pr = prodRows[0];
        if (Number(pr.product_archived) === 1 || Number(pr.product_active) !== 1) {
          allErrors.push({
            rowNumber: row.rowNumber,
            sku: row.sku,
            uploadedQuantity: String(row.quantityToAdd),
            errorCode: "PRODUCT_INACTIVE",
            errorMessage: `Product "${row.sku}" is inactive or archived.`,
          });
          continue;
        }
        if (Number(pr.variant_count) > 0) {
          allErrors.push({
            rowNumber: row.rowNumber,
            sku: row.sku,
            uploadedQuantity: String(row.quantityToAdd),
            errorCode: "VARIANT_SKU_REQUIRED",
            errorMessage: `Product "${row.sku}" has individual variants. Use the specific variant SKU(s) instead of the parent SKU.`,
          });
          continue;
        }
        targetProductId = Number(pr.product_id);
        targetVariantId = null;
        productName = String(pr.product_name);
      }

      // Lock inventory row strictly matching product vs variant
      const [invRows] =
        targetVariantId !== null
          ? await conn.query<
              (RowDataPacket & {
                id: number;
                available_stock: number;
                reserved_stock: number;
                damaged_stock: number;
                expiry_tracking_enabled: number;
              })[]
            >(
              `SELECT id, available_stock, reserved_stock, damaged_stock,
                      0 AS expiry_tracking_enabled
               FROM inventory
               WHERE variant_id = ?
               LIMIT 1 FOR UPDATE`,
              [targetVariantId]
            )
          : await conn.query<
              (RowDataPacket & {
                id: number;
                available_stock: number;
                reserved_stock: number;
                damaged_stock: number;
                expiry_tracking_enabled: number;
              })[]
            >(
              `SELECT id, available_stock, reserved_stock, damaged_stock,
                      0 AS expiry_tracking_enabled
               FROM inventory
               WHERE product_id = ? AND variant_id IS NULL
               LIMIT 1 FOR UPDATE`,
              [targetProductId]
            );

      const inv = invRows[0];
      if (!inv) {
        allErrors.push({
          rowNumber: row.rowNumber,
          sku: row.sku,
          uploadedQuantity: String(row.quantityToAdd),
          errorCode: "INVENTORY_NOT_FOUND",
          errorMessage: `No inventory record exists for SKU "${row.sku}". Review product/variant inventory setup before retrying.`,
        });
        continue;
      }

      const calc = calculateAdditiveStock({
        availableStock: Number(inv.available_stock || 0),
        reservedStock: Number(inv.reserved_stock || 0),
        quantityToAdd: row.quantityToAdd,
      });

      if (!calc.ok) {
        allErrors.push({
          rowNumber: row.rowNumber,
          sku: row.sku,
          uploadedQuantity: String(row.quantityToAdd),
          errorCode: "STOCK_OVERFLOW",
          errorMessage: calc.error,
        });
        continue;
      }

      // Update available_stock & current_stock preserving reserved_stock and damaged_stock
      await conn.execute<ResultSetHeader>(
        `UPDATE inventory
         SET available_stock = ?, current_stock = ?, updated_at = NOW()
         WHERE id = ?`,
        [calc.nextAvailable, calc.nextCurrent, inv.id]
      );

      updatedRecords += 1;
      totalUnitsAdded += row.quantityToAdd;
      updatedItems.push({
        rowNumber: row.rowNumber,
        sku: row.sku,
        productName,
        variantName,
        previousAvailable: calc.previousAvailable,
        quantityAdded: row.quantityToAdd,
        newAvailable: calc.nextAvailable,
      });
    }

    // Sort errors by original spreadsheet row number
    allErrors.sort((a, b) => a.rowNumber - b.rowNumber);

    for (const errRow of allErrors) {
      await conn.execute(
        `INSERT INTO inventory_bulk_upload_errors (
          upload_id, \`row_number\`, sku, uploaded_quantity, error_code, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [
          uploadId,
          errRow.rowNumber,
          errRow.sku ? errRow.sku.slice(0, 100) : null,
          errRow.uploadedQuantity ? errRow.uploadedQuantity.slice(0, 50) : null,
          errRow.errorCode,
          errRow.errorMessage.slice(0, 500),
        ]
      );
    }

    const errorRecords = allErrors.length;
    const processedRecords = updatedRecords + errorRecords;
    const finalStatus: BulkUploadStatus =
      updatedRecords === 0
        ? "FAILED"
        : errorRecords === 0
          ? "SUCCESS"
          : "PARTIAL_SUCCESS";

    await conn.execute(
      `UPDATE inventory_bulk_uploads
       SET processed_records = ?,
           updated_records = ?,
           error_records = ?,
           total_units_added = ?,
           status = ?,
           updated_at = NOW()
       WHERE id = ?`,
      [processedRecords, updatedRecords, errorRecords, totalUnitsAdded, finalStatus, uploadId]
    );

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";
    await conn.execute(
      `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
       VALUES ('INVENTORY_BULK_UPLOAD', ?, ?, ?, NULL, ?, ?, NOW())`,
      [
        String(uploadId),
        `BULK_STOCK_${finalStatus}`,
        auth.user.email,
        JSON.stringify({
          fileName: rawFileName,
          totalRecords: parsedFile.totalRecords,
          updatedRecords,
          errorRecords,
          totalUnitsAdded,
          status: finalStatus,
        }),
        ip,
      ]
    );

    await conn.commit();

    return ok(
      {
        uploadId,
        fileName: rawFileName,
        uploadedAt: new Date().toISOString(),
        totalRecords: parsedFile.totalRecords,
        processedRecords,
        updatedRecords,
        errorRecords,
        totalUnitsAdded,
        skippedEmptyRows: parsedFile.skippedEmptyRows,
        status: finalStatus,
        updatedItems,
        errors: allErrors,
      },
      "Bulk stock update processed"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    // Recovery: mark upload record as FAILED so it never stays stuck in PROCESSING
    await execute(
      `UPDATE inventory_bulk_uploads
       SET status = 'FAILED', error_records = total_records, updated_at = NOW()
       WHERE id = ?`,
      [uploadId]
    ).catch(() => {});
    console.error("Bulk stock upload processing error:", err);
    return serverError("Bulk stock update failed due to a database error. No stock changes were committed.");
  } finally {
    conn.release();
  }
}
