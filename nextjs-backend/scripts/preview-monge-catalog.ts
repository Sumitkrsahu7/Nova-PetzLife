import fs from "fs";
import path from "path";
import { parseMongeCatalog } from "./lib/monge-catalog";

const xlsPath = path.resolve(
  __dirname,
  "../../db/product-import/MONGE NEW MRP LIST.xls"
);
const previewOutPath = path.resolve(
  __dirname,
  "../../db/product-import/import_preview.json"
);

const preview = parseMongeCatalog(xlsPath);

fs.writeFileSync(previewOutPath, JSON.stringify(preview, null, 2), "utf8");

console.log("=== MONGE NEW MRP LIST.xls — IMPORT PREVIEW SUMMARY ===");
console.log(`Effective Date         : ${preview.effectiveDate}`);
console.log(`Sheet3 Rows            : ${preview.sheet3RowCount}`);
console.log(`Sheet1 Rows            : ${preview.sheet1RowCount}`);
console.log(`Total Parsed Rows      : ${preview.totalParsedRows}`);
console.log(`Unique Product Groups  : ${preview.uniqueProductCount}`);
console.log(`Continuation Rows      : ${preview.continuationRowCount}`);
console.log(`Clean VALID Rows       : ${preview.validRowCount}`);
console.log(`NEEDS_REVIEW Rows      : ${preview.needsReviewCount}`);
console.log(`CONFLICT Rows          : ${preview.conflictCount}`);
console.log(`Cross-Sheet Conflicts  : ${preview.crossSheetConflicts.length}`);
console.log(`Preview JSON saved to  : ${previewOutPath}`);

console.log("\n=== ROWS WITH ISSUES / CONFLICTS ===");
for (const row of preview.rows) {
  if (row.issues.length > 0) {
    const msgs = row.issues.map((i) => `[${i.code}] ${i.message}`).join(" | ");
    console.log(
      `${row.sourceSheet} R${row.sourceRow} (Sr:${row.srNo}) | ${row.resolvedProductName} (${row.normalizedPackSize}) | ${row.importStatus} => ${msgs}`
    );
  }
}
