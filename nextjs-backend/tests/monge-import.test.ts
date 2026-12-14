import test from "node:test";
import assert from "node:assert/strict";
import path from "path";
import {
  normalizePackSize,
  parseMongeCatalog,
  validateHsn,
} from "../scripts/lib/monge-catalog";

const xlsPath = path.resolve(
  __dirname,
  "../../db/product-import/MONGE NEW MRP LIST.xls"
);

test("normalizePackSize standardizes spacing and units", () => {
  assert.equal(normalizePackSize("100GMS"), "100 g");
  assert.equal(normalizePackSize("1.5 Kg"), "1.5 kg");
  assert.equal(normalizePackSize("3kg "), "3 kg");
  assert.equal(normalizePackSize("415 gm"), "415 g");
});

test("validateHsn rejects packing text and accepts numeric HSN codes", () => {
  assert.deepEqual(validateHsn(23091000), {
    rawHsn: "23091000",
    validHsn: "23091000",
  });
  assert.deepEqual(validateHsn("20kg x 1"), {
    rawHsn: "20kg x 1",
    validHsn: null,
  });
  assert.deepEqual(validateHsn(null), { rawHsn: null, validHsn: null });
});

test("parseMongeCatalog parses all 94 Sheet3 + 4 Sheet1 rows and flags issues", () => {
  const preview = parseMongeCatalog(xlsPath);

  assert.equal(preview.sheet3RowCount, 94);
  assert.equal(preview.sheet1RowCount, 4);
  assert.equal(preview.totalParsedRows, 98);
  assert.equal(preview.validRowCount, 71);
  assert.equal(preview.needsReviewCount + preview.conflictCount, 27);
  assert.equal(preview.continuationRowCount, 10);
  assert.equal(preview.crossSheetConflicts.length, 4);

  const missingDpCount = preview.rows.filter((r) =>
    r.issues.some((i) => i.code === "MISSING_DP1" || i.code === "MISSING_DP2")
  ).length;
  assert.equal(missingDpCount, 6);

  // Verify clean row uses STRUCTURALLY_VALID status
  const cleanRow = preview.rows.find(
    (r) => r.sourceSheet === "Sheet3" && r.sourceRow === 4
  );
  assert.ok(cleanRow);
  assert.equal(cleanRow.importStatus, "STRUCTURALLY_VALID");

  // Verify continuation row inherits All4Pets - Mr. Puppy
  const contRow = preview.rows.find(
    (r) => r.sourceSheet === "Sheet3" && r.sourceRow === 5
  );
  assert.ok(contRow);
  assert.equal(contRow.isContinuationRow, true);
  assert.equal(contRow.resolvedProductName, "All4Pets - Mr. Puppy");
  assert.equal(contRow.normalizedPackSize, "3 kg");

  // Verify packing text in HSN column is flagged as INVALID_HSN
  const badHsnRow = preview.rows.find(
    (r) => r.sourceSheet === "Sheet3" && r.sourceRow === 27
  );
  assert.ok(badHsnRow);
  assert.equal(badHsnRow.validHsn, null);
  assert.ok(badHsnRow.issues.some((i) => i.code === "INVALID_HSN"));

  // Verify missing DP1/DP2 stays null (never coerced to 0)
  const blankDp2Row = preview.rows.find(
    (r) => r.sourceSheet === "Sheet3" && r.sourceRow === 8
  );
  assert.ok(blankDp2Row);
  assert.equal(blankDp2Row.dp2, null);

  // Verify Sheet1 NEW MRP vs Scheme Discount inconsistency is flagged
  const s1Row = preview.rows.find(
    (r) => r.sourceSheet === "Sheet1" && r.sourceRow === 5
  );
  assert.ok(s1Row);
  assert.ok(s1Row.issues.some((i) => i.code === "NEW_MRP_VS_SCHEME_INCONSISTENCY"));

  // Regression: no productGroup mixes brands, and no STRUCTURALLY_VALID-only group has duplicate pack sizes
  for (const grp of preview.productGroups) {
    const brands = new Set(grp.variants.map((v) => v.brand));
    assert.equal(brands.size, 1, `Brand collision in group ${grp.productKey}`);
    const validOnly = grp.variants.filter((v) => v.importStatus === "STRUCTURALLY_VALID");
    const validPacks = validOnly.map((v) => v.normalizedPackSize);
    assert.equal(
      new Set(validPacks).size,
      validPacks.length,
      `Duplicate pack size among STRUCTURALLY_VALID rows in ${grp.productKey}`
    );
  }
});
