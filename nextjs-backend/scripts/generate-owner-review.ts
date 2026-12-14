import fs from "fs";
import path from "path";
import { CatalogImportPreview, ParsedCatalogRow } from "./lib/monge-catalog";

const previewJsonPath = path.resolve(
  __dirname,
  "../../db/product-import/import_preview.json"
);
const outMdPath = path.resolve(
  __dirname,
  "../../db/product-import/CATALOG_IMPORT_OWNER_REVIEW.md"
);

const preview = JSON.parse(
  fs.readFileSync(previewJsonPath, "utf8")
) as CatalogImportPreview;

function proposeResolution(row: ParsedCatalogRow): string {
  const proposals: string[] = [];
  for (const issue of row.issues) {
    switch (issue.code) {
      case "INVALID_HSN":
        proposals.push(
          `[PROPOSAL] Confirm HSN (other dry dog food rows use 23091000; current cell is "${row.rawHsn}")`
        );
        break;
      case "MISSING_HSN":
        proposals.push(
          `[PROPOSAL] Inherit HSN 23091000 from matching Sheet3 row or confirm official HSN`
        );
        break;
      case "MISSING_DP1":
        proposals.push(
          `[PROPOSAL] Leave dp_1 NULL in staging until owner supplies or confirms dp_2 (${row.dp2})`
        );
        break;
      case "MISSING_DP2":
        proposals.push(
          `[PROPOSAL] Leave dp_2 NULL in staging until owner confirms if dp_1 (${row.dp1}) applies`
        );
        break;
      case "DP_SPREAD_ANOMALY":
        proposals.push(
          `[PROPOSAL] Confirm whether dp_1 (${row.dp1}) is a typo or valid; do not auto-correct`
        );
        break;
      case "NAME_PACK_MISMATCH":
        proposals.push(
          `[PROPOSAL] Confirm whether product name should omit "2.5 Kg" for 12 kg variant`
        );
        break;
      case "AMBIGUOUS_BRAND_OR_PET_TYPE":
        proposals.push(
          `[PROPOSAL] Confirm species (DOG / CAT / ALL) for Vet Solution / section item`
        );
        break;
      case "CROSS_SHEET_CONFLICT":
        proposals.push(
          `[PROPOSAL] Keep Sheet1 vs Sheet3 precedence unresolved until owner confirms which sheet wins`
        );
        break;
      case "NEW_MRP_VS_SCHEME_INCONSISTENCY":
        proposals.push(
          `[PROPOSAL] Clarify with supplier/owner whether NEW MRP (${row.newMrp}) is a revised MRP while Scheme Discount (${row.schemeDiscountPct}%) is a separate trade scheme; preserve both values unchanged`
        );
        break;
    }
  }
  return proposals.join("<br>");
}

const fmt = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "*(blank/null)*" : String(v);

const rowRef = (r: ParsedCatalogRow) => `${r.sourceSheet} R${r.sourceRow}`;
const byIssue = (code: string) =>
  preview.rows.filter((r) => r.issues.some((i) => i.code === code));

const flaggedRows = preview.rows.filter((r) => r.issues.length > 0);
const missingDpRows = preview.rows.filter(
  (r) =>
    r.issues.some((i) => i.code === "MISSING_DP1" || i.code === "MISSING_DP2")
);
const invalidHsnRows = byIssue("INVALID_HSN");
const missingHsnRows = byIssue("MISSING_HSN");
const dpSpreadRows = byIssue("DP_SPREAD_ANOMALY");
const namePackRows = byIssue("NAME_PACK_MISMATCH");
const ambiguousSpeciesRows = byIssue("AMBIGUOUS_BRAND_OR_PET_TYPE");
const newMrpDiscrepancyRows = byIssue("NEW_MRP_VS_SCHEME_INCONSISTENCY");
const crossSheetConflictRows = byIssue("CROSS_SHEET_CONFLICT");

const lines: string[] = [
  "# Nova PetzLife — Catalog Import Owner-Approval Review",
  "",
  `**Source Workbook:** \`db/product-import/MONGE NEW MRP LIST.xls\` (Effective Date: \`${preview.effectiveDate}\`)`,
  "**Status:** Pending Owner Approval (local-only, gitignored; no live DB changes executed)",
  "",
  "## 1. Readiness & Validation Breakdown (Programmatic from `import_preview.json`)",
  "",
  "| Stage | Count | Explanation |",
  "| :--- | :---: | :--- |",
  `| **Source data successfully parsed** | **${preview.totalParsedRows}** | \`Sheet3\`: ${preview.sheet3RowCount} rows, \`Sheet1\`: ${preview.sheet1RowCount} rows (${preview.uniqueProductCount} unique product groups, ${preview.continuationRowCount} continuation rows) |`,
  `| **Structurally valid catalog records (\`STRUCTURALLY_VALID\`)** | **${preview.validRowCount}** | Valid numeric HSN \`23091000\`, \`18%\` GST, non-null \`dp_1\`/\`dp_2\`/\`mrp\`, unambiguous brand/species (business mappings & legal tax verification still pending) |`,
  `| **Flagged rows (\`NEEDS_REVIEW\` + \`CONFLICT\`, counted once per row)** | **${flaggedRows.length}** | \`NEEDS_REVIEW\`: ${preview.needsReviewCount}, \`CONFLICT\`: ${preview.conflictCount} |`,
  "| **Business-approved records** | **0** | Pending owner confirmation on Global Decisions G1–G3 and flagged rows |",
  "| **Tax-verified records** | **0** | Workbook HSN/GST values are source-supplied and not yet legally verified |",
  "| **Ready-to-import records** | **0** | Live catalog import is blocked until owner approval |",
  "",
  "### Programmatic Issue Counts (All Rows)",
  "",
  `- **Missing DP (\`MISSING_DP1\` / \`MISSING_DP2\`): ${missingDpRows.length} rows** (${missingDpRows.map(rowRef).join(", ")}) — kept as \`null\`, never coerced to \`0\`.`,
  `- **Invalid HSN (\`INVALID_HSN\`): ${invalidHsnRows.length} rows** (${invalidHsnRows.map(rowRef).join(", ")}) — packing text in HSN column.`,
  `- **Missing HSN (\`MISSING_HSN\`): ${missingHsnRows.length} rows** (${missingHsnRows.map(rowRef).join(", ")}) — \`Sheet1\` has no HSN column.`,
  `- **DP Spread Anomaly (\`DP_SPREAD_ANOMALY\`): ${dpSpreadRows.length} row** (${dpSpreadRows.map(rowRef).join(", ")}).`,
  `- **Name/Pack Mismatch (\`NAME_PACK_MISMATCH\`): ${namePackRows.length} row** (${namePackRows.map(rowRef).join(", ")}).`,
  `- **Ambiguous Species (\`AMBIGUOUS_BRAND_OR_PET_TYPE\`): ${ambiguousSpeciesRows.length} rows** (${ambiguousSpeciesRows.map(rowRef).join(", ")}).`,
  `- **NEW MRP vs Scheme Discrepancy (\`NEW_MRP_VS_SCHEME_INCONSISTENCY\`): ${newMrpDiscrepancyRows.length} rows** (${newMrpDiscrepancyRows.map(rowRef).join(", ")}).`,
  `- **Cross-Sheet Conflicts (\`CROSS_SHEET_CONFLICT\`): ${crossSheetConflictRows.length} rows (${preview.crossSheetConflicts.length} overlapping SKU pairs)** (${crossSheetConflictRows.map(rowRef).join(", ")}).`,
  "",
  "## 2. Global Owner Confirmations Required",
  "",
  "| # | Question | Scope | Owner Decision |",
  "| :---: | :--- | :--- | :--- |",
  "| **G1** | What is `dp_1` vs `dp_2`? Which one is `purchase_cost`? | Catalog Import | `[ ] dp_1 is cost  [ ] dp_2 is cost  [ ] Other: ______` |",
  "| **G2** | What should `base_price` (storefront selling price) be? | Catalog Import | `[ ] MRP  [ ] NEW MRP where present  [ ] Custom` |",
  "| **G3** | For the 4 overlapping SKUs, should `Sheet1` supersede `Sheet3`? | Catalog Import | `[ ] Yes, Sheet1 wins  [ ] No, keep Sheet3` |",
  "| **G4** | Legal Tax Invoice Config (`STORE_GSTIN` & legal trade name) | **Invoice Issuance Only** *(does NOT block catalog staging)* | `GSTIN: ______________` |",
  "",
  "> **Note on Invoice Configuration:** `STORE_GSTIN` is intentionally separated from catalog import approval. Tax-invoice (`TAX_INVOICE`) issuance remains disabled (orders generate `ORDER_RECEIPT`) until legal GST details are verified and configured.",
  "",
  "## 3. Flagged Rows Requiring Owner Review (`NEEDS_REVIEW` & `CONFLICT` — " + flaggedRows.length + " Unique Rows)",
  "",
  "| Sheet | Row | Sr | Product Name | Pack | DP1 | DP2 | MRP | NEW MRP | Scheme % | HSN | GST % | Status | Exact Validation Issue(s) | Proposed Resolution (Proposal Only) | Owner Decision |",
  "| :--- | :---: | :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- |",
];

for (const row of flaggedRows) {
  const issueText = row.issues.map((i) => `\`${i.code}\`: ${i.message}`).join("<br>");
  lines.push(
    `| ${row.sourceSheet} | ${row.sourceRow} | ${fmt(row.srNo)} | ${row.resolvedProductName} | ${row.rawPackSize} | ${fmt(row.dp1)} | ${fmt(row.dp2)} | ${fmt(row.mrp)} | ${fmt(row.newMrp)} | ${fmt(row.schemeDiscountPct)} | ${fmt(row.rawHsn)} | ${fmt(row.gstRatePercent)} | **${row.importStatus}** | ${issueText} | ${proposeResolution(row)} | \`[ ] Approved  [ ] Edit: ____\` |`
  );
}

lines.push(
  "",
  `## 4. Structurally Valid Rows Reference (${preview.validRowCount} \`STRUCTURALLY_VALID\` Rows)`,
  "",
  `All ${preview.validRowCount} \`STRUCTURALLY_VALID\` rows have source-supplied numeric 8-digit HSN \`23091000\`, \`18%\` GST, non-null \`dp_1\`, \`dp_2\`, \`mrp\`, and unambiguous brand/species. Full row-by-row JSON is stored in \`db/product-import/import_preview.json\`.`
);

fs.writeFileSync(outMdPath, lines.join("\n"), "utf8");
console.log(
  `Generated ${outMdPath}: total=${preview.totalParsedRows}, structurallyValid=${preview.validRowCount}, flagged=${flaggedRows.length}, missingDp=${missingDpRows.length}.`
);
