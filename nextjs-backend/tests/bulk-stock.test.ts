import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  buildErrorReportCsv,
  buildErrorReportXlsx,
  buildSampleTemplateCsv,
  buildSampleTemplateXlsx,
  calculateAdditiveStock,
  MAX_QTY_PER_ROW,
  parseBulkStockBuffer,
  parsePositiveWholeQuantity,
  sanitizeCsvCell,
  validateBulkRows,
} from "../lib/bulk-stock";

test("parseBulkStockBuffer counts only non-empty rows and ignores blank, whitespace, and trailing rows", () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ["SKU", "Quantity to Add"],
    ["  PED-001  ", 20],
    ["", ""],
    ["   ", "   "],
    ["PED-002-1KG", 10],
    ["\u00A0", "\t"],
    ["PED-003-3KG", 15],
    ["", ""],
  ]);
  // Simulate 500 trailing formatted empty rows by expanding sheet !ref
  ws["!ref"] = "A1:B508";
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));

  const parsed = parseBulkStockBuffer(buf, "january.xlsx");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.totalRecords, 3);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].rowNumber, 2);
  assert.equal(parsed.rows[0].sku, "PED-001");
  assert.equal(parsed.rows[1].rowNumber, 5);
  assert.equal(parsed.rows[2].rowNumber, 7);
  assert.ok(parsed.skippedEmptyRows >= 500);

  const validated = validateBulkRows(parsed.rows);
  assert.equal(validated.validRows.length, 3);
  assert.equal(validated.errors.length, 0);
});

test("parseBulkStockBuffer supports valid CSV and rejects invalid extensions, headers, and malformed files", () => {
  const csvBuf = Buffer.from("SKU,Quantity to Add\r\nPED-001,25\r\n  \r\nPED-002,5\r\n", "utf8");
  const parsed = parseBulkStockBuffer(csvBuf, "stock.csv");
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.totalRecords, 2);
  }

  const badExt = parseBulkStockBuffer(csvBuf, "malware.exe");
  assert.equal(badExt.ok, false);

  const emptyBuf = parseBulkStockBuffer(Buffer.alloc(0), "empty.csv");
  assert.equal(emptyBuf.ok, false);

  const badHeaders = parseBulkStockBuffer(Buffer.from("Code,Amount\r\nA,1\r\n"), "wrong.csv");
  assert.equal(badHeaders.ok, false);

  const badXlsx = parseBulkStockBuffer(Buffer.from("not-an-excel-zip-file"), "broken.xlsx");
  assert.equal(badXlsx.ok, false);
});

test("validateBulkRows detects duplicate SKUs, missing SKU, and invalid quantities", () => {
  const res = validateBulkRows([
    { rowNumber: 2, sku: "PED-001", rawQuantity: 10 },
    { rowNumber: 3, sku: "ped-001", rawQuantity: 5 },
    { rowNumber: 4, sku: "", rawQuantity: 5 },
    { rowNumber: 5, sku: "PED-002", rawQuantity: 0 },
    { rowNumber: 6, sku: "PED-003", rawQuantity: -4 },
    { rowNumber: 7, sku: "PED-004", rawQuantity: 2.5 },
    { rowNumber: 8, sku: "PED-005", rawQuantity: "abc" },
    { rowNumber: 9, sku: "PED-006", rawQuantity: MAX_QTY_PER_ROW + 1 },
    { rowNumber: 10, sku: "PED-007", rawQuantity: "12" },
  ]);

  assert.equal(res.validRows.length, 2);
  assert.equal(res.validRows[0].sku, "PED-001");
  assert.equal(res.validRows[1].sku, "PED-007");
  assert.equal(res.validRows[1].quantityToAdd, 12);

  assert.deepEqual(
    res.errors.map((e) => [e.rowNumber, e.errorCode]),
    [
      [3, "DUPLICATE_SKU"],
      [4, "INVALID_FILE_ROW"],
      [5, "INVALID_QUANTITY"],
      [6, "INVALID_QUANTITY"],
      [7, "INVALID_QUANTITY"],
      [8, "INVALID_QUANTITY"],
      [9, "INVALID_QUANTITY"],
    ]
  );
});

test("parsePositiveWholeQuantity rejects booleans and whitespace", () => {
  assert.equal(parsePositiveWholeQuantity(true).ok, false);
  assert.equal(parsePositiveWholeQuantity("   ").ok, false);
  assert.equal(parsePositiveWholeQuantity("10").ok, true);
});

test("calculateAdditiveStock increases available & current while preserving reserved stock and guarding overflow", () => {
  // Simple existing stock: 10 + 20 = 30
  const r1 = calculateAdditiveStock({ availableStock: 10, reservedStock: 0, quantityToAdd: 20 });
  assert.equal(r1.ok, true);
  if (r1.ok) {
    assert.equal(r1.previousAvailable, 10);
    assert.equal(r1.nextAvailable, 30);
    assert.equal(r1.nextCurrent, 30);
  }

  // With reserved stock: available=10, reserved=4, add=20 -> available=30, current=34
  const r2 = calculateAdditiveStock({ availableStock: 10, reservedStock: 4, quantityToAdd: 20 });
  assert.equal(r2.ok, true);
  if (r2.ok) {
    assert.equal(r2.nextAvailable, 30);
    assert.equal(r2.nextCurrent, 34);
    assert.equal(r2.reservedStock, 4);
  }

  // Overflow guard
  const r3 = calculateAdditiveStock({ availableStock: 100_000_000, reservedStock: 0, quantityToAdd: 5 });
  assert.equal(r3.ok, false);
});

test("sanitizeCsvCell neutralizes CSV formula injection and escapes quotes/commas", () => {
  assert.equal(sanitizeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(sanitizeCsvCell("-1+1"), "'-1+1");
  assert.equal(sanitizeCsvCell("@SUM(1+1)"), "'@SUM(1+1)");
  assert.equal(sanitizeCsvCell('SKU "A", B'), '"SKU ""A"", B"');

  const csv = buildErrorReportCsv([
    {
      rowNumber: 2,
      sku: "=BAD",
      uploadedQuantity: "-5",
      errorCode: "INVALID_QUANTITY",
      errorMessage: "Must be positive",
    },
  ]);
  assert.ok(csv.includes("'=BAD"));
  assert.ok(csv.includes("'-5"));

  const xlsxBuf = buildErrorReportXlsx([]);
  assert.ok(xlsxBuf.length > 0);
  assert.ok(buildSampleTemplateXlsx().length > 0);
  assert.ok(buildSampleTemplateCsv().includes("Quantity to Add"));
});
