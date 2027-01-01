import * as XLSX from "xlsx";

export const MAX_BULK_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_BULK_ROWS = 2000;
export const MAX_QTY_PER_ROW = 1_000_000;
export const MAX_STOCK_TOTAL = 100_000_000;
export const ALLOWED_BULK_EXTENSIONS = new Set([".xlsx", ".xls", ".csv"]);

export type BulkUploadStatus =
  | "PROCESSING"
  | "SUCCESS"
  | "PARTIAL_SUCCESS"
  | "FAILED";

export type BulkErrorCode =
  | "SKU_NOT_FOUND"
  | "DUPLICATE_SKU"
  | "INVALID_QUANTITY"
  | "INVENTORY_NOT_FOUND"
  | "PRODUCT_INACTIVE"
  | "VARIANT_SKU_REQUIRED"
  | "BATCH_TRACKED_ITEM"
  | "STOCK_OVERFLOW"
  | "INVALID_FILE_ROW"
  | "DATABASE_UPDATE_FAILED";

export interface RawBulkRow {
  rowNumber: number; // 1-based original Excel/CSV row number
  sku: string;
  rawQuantity: unknown;
}

export interface ValidatedBulkRow {
  rowNumber: number;
  sku: string;
  normalizedSku: string;
  quantityToAdd: number;
}

export interface BulkRowError {
  rowNumber: number;
  sku: string | null;
  uploadedQuantity: string | null;
  errorCode: BulkErrorCode;
  errorMessage: string;
}

export interface ParsedBulkFileResult {
  ok: true;
  totalRecords: number;
  rows: RawBulkRow[];
  skippedEmptyRows: number;
}

export interface ParsedBulkFileError {
  ok: false;
  error: string;
}

export function getFileExtension(fileName: string): string {
  const clean = String(fileName || "").trim().toLowerCase();
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx) : "";
}

export function isCellBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") {
    return value.replace(/[\s\u00A0\u200B\uFEFF]+/g, "").length === 0;
  }
  return false;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .replace(/[\uFEFF\u200B]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u00A0\u200B\uFEFF]/g, " ")
    .trim();
}

/**
 * Parses an .xlsx, .xls, or .csv buffer into non-empty data rows.
 * Excludes header, completely empty rows, whitespace-only rows, and trailing formatted rows.
 */
export function parseBulkStockBuffer(
  buffer: Buffer,
  fileName: string
): ParsedBulkFileResult | ParsedBulkFileError {
  const ext = getFileExtension(fileName);
  if (!ALLOWED_BULK_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: "Unsupported file format. Please upload an .xlsx, .xls, or .csv file.",
    };
  }

  if (!buffer || buffer.length === 0) {
    return { ok: false, error: "The uploaded file is empty." };
  }

  if (buffer.length > MAX_BULK_FILE_BYTES) {
    return {
      ok: false,
      error: `File size exceeds the maximum limit of ${MAX_BULK_FILE_BYTES / (1024 * 1024)} MB.`,
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: "buffer",
      raw: true,
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      cellNF: false,
      sheetStubs: false,
    });
  } catch {
    return {
      ok: false,
      error: "Malformed or unreadable spreadsheet file. Please check the file and try again.",
    };
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { ok: false, error: "The uploaded file does not contain any sheets." };
  }

  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet || !sheet["!ref"]) {
    return { ok: false, error: "The uploaded sheet is empty." };
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
    blankrows: false,
  });

  if (!matrix || matrix.length === 0) {
    return { ok: false, error: "The uploaded sheet contains no data." };
  }

  // Locate header row (first non-empty row)
  const rawRange = XLSX.utils.decode_range(sheet["!ref"]);
  let headerIdx = -1;
  let skuCol = -1;
  let qtyCol = -1;

  for (let r = rawRange.s.r; r <= Math.min(rawRange.e.r, rawRange.s.r + 10); r++) {
    const rowVals: unknown[] = [];
    let allBlank = true;
    for (let c = rawRange.s.c; c <= rawRange.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      const v = cell ? cell.v : "";
      if (!isCellBlank(v)) allBlank = false;
      rowVals.push(v);
    }
    if (allBlank) continue;

    const normalized = rowVals.map(normalizeHeader);
    skuCol = normalized.findIndex((h) => h === "sku" || h === "product sku" || h === "variant sku");
    qtyCol = normalized.findIndex(
      (h) =>
        h === "quantity to add" ||
        h === "qty to add" ||
        h === "quantity" ||
        h === "qty" ||
        h === "add quantity"
    );
    headerIdx = r;
    break;
  }

  if (headerIdx === -1) {
    return { ok: false, error: "The uploaded file contains no header or data rows." };
  }

  if (skuCol === -1 || qtyCol === -1) {
    return {
      ok: false,
      error:
        'Invalid template columns. Required headers are "SKU" and "Quantity to Add". Download the sample template to ensure the right format.',
    };
  }

  const rows: RawBulkRow[] = [];
  let skippedEmptyRows = 0;

  for (let r = headerIdx + 1; r <= rawRange.e.r; r++) {
    // Check strictly across ALL columns of the row so stray values aren't silently swallowed
    let rowHasAnyContent = false;
    for (let c = rawRange.s.c; c <= rawRange.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (cell && !isCellBlank(cell.v)) {
        rowHasAnyContent = true;
        break;
      }
    }

    if (!rowHasAnyContent) {
      skippedEmptyRows += 1;
      continue;
    }

    const skuCell = sheet[XLSX.utils.encode_cell({ r, c: rawRange.s.c + skuCol })];
    const qtyCell = sheet[XLSX.utils.encode_cell({ r, c: rawRange.s.c + qtyCol })];

    rows.push({
      rowNumber: r + 1, // 1-based Excel/CSV row number
      sku: cellToString(skuCell ? skuCell.v : ""),
      rawQuantity: qtyCell ? qtyCell.v : "",
    });

    if (rows.length > MAX_BULK_ROWS) {
      return {
        ok: false,
        error: `Too many data rows. Maximum allowed per upload is ${MAX_BULK_ROWS.toLocaleString("en-IN")} non-empty rows.`,
      };
    }
  }

  if (rows.length === 0) {
    return {
      ok: false,
      error: "No non-empty data rows found. Please add at least one SKU and Quantity to Add.",
    };
  }

  return {
    ok: true,
    totalRecords: rows.length,
    rows,
    skippedEmptyRows,
  };
}

/**
 * Parses a positive whole integer quantity strictly.
 * Rejects 0, negatives, decimals, booleans, formulas, NaN, Infinity, and values above MAX_QTY_PER_ROW.
 */
export function parsePositiveWholeQuantity(raw: unknown): {
  ok: true;
  value: number;
} | {
  ok: false;
  message: string;
} {
  if (raw === null || raw === undefined || isCellBlank(raw)) {
    return { ok: false, message: "Quantity to Add is required." };
  }
  if (typeof raw === "boolean") {
    return { ok: false, message: "Quantity to Add must be a positive whole number." };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { ok: false, message: "Quantity to Add must be a whole integer (no decimals)." };
    }
    if (raw <= 0) {
      return { ok: false, message: "Quantity to Add must be greater than 0." };
    }
    if (raw > MAX_QTY_PER_ROW) {
      return {
        ok: false,
        message: `Quantity to Add cannot exceed ${MAX_QTY_PER_ROW.toLocaleString("en-IN")} units per row.`,
      };
    }
    return { ok: true, value: raw };
  }

  const trimmed = cellToString(raw);
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      message: "Quantity to Add must be a positive whole integer.",
    };
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0) {
    return {
      ok: false,
      message: "Quantity to Add must be greater than 0.",
    };
  }
  if (n > MAX_QTY_PER_ROW) {
    return {
      ok: false,
      message: `Quantity to Add cannot exceed ${MAX_QTY_PER_ROW.toLocaleString("en-IN")} units per row.`,
    };
  }
  return { ok: true, value: n };
}

/**
 * Validates non-empty rows for missing SKU, invalid quantity, and duplicate SKUs within the file.
 */
export function validateBulkRows(rawRows: RawBulkRow[]): {
  validRows: ValidatedBulkRow[];
  errors: BulkRowError[];
} {
  const validRows: ValidatedBulkRow[] = [];
  const errors: BulkRowError[] = [];
  const seenSkus = new Map<string, number>(); // normalizedSku -> first rowNumber

  for (const row of rawRows) {
    const sku = row.sku.trim();
    const rawQtyDisplay = isCellBlank(row.rawQuantity) ? null : cellToString(row.rawQuantity).slice(0, 50);

    if (!sku) {
      errors.push({
        rowNumber: row.rowNumber,
        sku: null,
        uploadedQuantity: rawQtyDisplay,
        errorCode: "INVALID_FILE_ROW",
        errorMessage: "SKU is missing.",
      });
      continue;
    }

    if (sku.length > 100) {
      errors.push({
        rowNumber: row.rowNumber,
        sku: sku.slice(0, 100),
        uploadedQuantity: rawQtyDisplay,
        errorCode: "INVALID_FILE_ROW",
        errorMessage: "SKU exceeds the maximum length of 100 characters.",
      });
      continue;
    }

    const normalizedSku = sku.toUpperCase();
    const firstRow = seenSkus.get(normalizedSku);
    if (firstRow !== undefined) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        uploadedQuantity: rawQtyDisplay,
        errorCode: "DUPLICATE_SKU",
        errorMessage: `Duplicate SKU "${sku}" in the uploaded file (first seen on row ${firstRow}).`,
      });
      continue;
    }
    seenSkus.set(normalizedSku, row.rowNumber);

    const qtyCheck = parsePositiveWholeQuantity(row.rawQuantity);
    if (!qtyCheck.ok) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        uploadedQuantity: rawQtyDisplay,
        errorCode: "INVALID_QUANTITY",
        errorMessage: qtyCheck.message,
      });
      continue;
    }

    validRows.push({
      rowNumber: row.rowNumber,
      sku,
      normalizedSku,
      quantityToAdd: qtyCheck.value,
    });
  }

  return { validRows, errors };
}

/**
 * Matches established calculation rules from /api/v1/admin/inventory/adjust:
 * - available_stock increases by quantityToAdd
 * - current_stock = nextAvailable + Math.max(0, reservedStock)
 * - reserved_stock and damaged_stock remain untouched
 */
export function calculateAdditiveStock(params: {
  availableStock: number;
  reservedStock: number;
  quantityToAdd: number;
}):
  | { ok: true; previousAvailable: number; nextAvailable: number; nextCurrent: number; reservedStock: number }
  | { ok: false; error: string } {
  const previousAvailable = Math.max(0, Math.trunc(Number(params.availableStock) || 0));
  const reservedStock = Math.max(0, Math.trunc(Number(params.reservedStock) || 0));
  const qty = Math.trunc(Number(params.quantityToAdd) || 0);

  if (qty <= 0 || !Number.isSafeInteger(qty)) {
    return { ok: false, error: "Quantity to add must be a positive whole integer." };
  }

  const nextAvailable = previousAvailable + qty;
  const nextCurrent = nextAvailable + reservedStock;

  if (!Number.isSafeInteger(nextAvailable) || !Number.isSafeInteger(nextCurrent) || nextCurrent > MAX_STOCK_TOTAL) {
    return {
      ok: false,
      error: `Updated stock would exceed the maximum allowed limit of ${MAX_STOCK_TOTAL.toLocaleString("en-IN")} units.`,
    };
  }

  return {
    ok: true,
    previousAvailable,
    nextAvailable,
    nextCurrent,
    reservedStock,
  };
}

/**
 * Neutralizes CSV formula injection (Excel/Calc) by prefixing dangerous leading chars with `'`.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildErrorReportCsv(errors: BulkRowError[]): string {
  const header = ["Row Number", "SKU", "Quantity to Add", "Error Code", "Error Message"]
    .map(sanitizeCsvCell)
    .join(",");
  const lines = errors.map((e) =>
    [
      e.rowNumber,
      e.sku ?? "",
      e.uploadedQuantity ?? "",
      e.errorCode,
      e.errorMessage,
    ]
      .map(sanitizeCsvCell)
      .join(",")
  );
  return [header, ...lines].join("\r\n");
}

export function buildErrorReportXlsx(errors: BulkRowError[]): Buffer {
  const data = errors.map((e) => ({
    "Row Number": e.rowNumber,
    SKU: e.sku ?? "",
    "Quantity to Add": e.uploadedQuantity ?? "",
    "Error Code": e.errorCode,
    "Error Message": e.errorMessage,
  }));
  const ws = XLSX.utils.json_to_sheet(
    data.length > 0
      ? data
      : [{ "Row Number": "", SKU: "", "Quantity to Add": "", "Error Code": "", "Error Message": "No errors" }]
  );
  ws["!cols"] = [{ wch: 12 }, { wch: 24 }, { wch: 18 }, { wch: 24 }, { wch: 52 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Errors");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export function buildSampleTemplateXlsx(): Buffer {
  const rows = [
    { SKU: "PED-001", "Quantity to Add": 20 },
    { SKU: "PED-002-1KG", "Quantity to Add": 10 },
    { SKU: "PED-003-3KG", "Quantity to Add": 15 },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 24 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stock Update Template");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export function buildSampleTemplateCsv(): string {
  return ["SKU,Quantity to Add", "PED-001,20", "PED-002-1KG,10", "PED-003-3KG,15"].join("\r\n");
}
