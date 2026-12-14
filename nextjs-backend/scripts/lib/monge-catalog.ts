import { CellValue, parseXlsFile } from "./biff8-xls";

export type ImportStatus = "STRUCTURALLY_VALID" | "NEEDS_REVIEW" | "CONFLICT";

export interface CatalogValidationIssue {
  code:
    | "INVALID_HSN"
    | "MISSING_HSN"
    | "MISSING_GST"
    | "MISSING_DP1"
    | "MISSING_DP2"
    | "DP_SPREAD_ANOMALY"
    | "NAME_PACK_MISMATCH"
    | "CROSS_SHEET_CONFLICT"
    | "AMBIGUOUS_BRAND_OR_PET_TYPE"
    | "NEW_MRP_VS_SCHEME_INCONSISTENCY";
  severity: "ERROR" | "WARNING";
  message: string;
}

export interface ParsedCatalogRow {
  sourceSheet: "Sheet3" | "Sheet1";
  sourceRow: number; // 1-based Excel row
  srNo: number | null;
  section: string;
  rawProductName: string | null;
  resolvedProductName: string;
  isContinuationRow: boolean;
  brand: string;
  petType: "DOG" | "CAT" | "ALL";
  categoryName: string;
  rawPackSize: string;
  normalizedPackSize: string;
  shipperPacking: string | null;
  rawHsn: string | null;
  validHsn: string | null;
  rawGst: number | null;
  gstRatePercent: number | null;
  dp1: number | null;
  dp2: number | null;
  mrp: number | null;
  schemeDiscountPct: number | null;
  newMrp: number | null;
  importStatus: ImportStatus;
  issues: CatalogValidationIssue[];
}

export interface ProductGroupPreview {
  productKey: string;
  productName: string;
  brand: string;
  petType: "DOG" | "CAT" | "ALL";
  categoryName: string;
  variants: ParsedCatalogRow[];
}

export interface CatalogImportPreview {
  effectiveDate: string;
  totalParsedRows: number;
  sheet3RowCount: number;
  sheet1RowCount: number;
  validRowCount: number;
  needsReviewCount: number;
  conflictCount: number;
  uniqueProductCount: number;
  totalVariantCount: number;
  continuationRowCount: number;
  crossSheetConflicts: Array<{
    productName: string;
    normalizedPackSize: string;
    sheet3Row: number;
    sheet1Row: number;
    sheet3Pricing: { dp1: number | null; dp2: number | null; mrp: number | null };
    sheet1Pricing: { dp1: number | null; mrp: number | null; schemeDiscountPct: number | null; newMrp: number | null };
  }>;
  rows: ParsedCatalogRow[];
  productGroups: ProductGroupPreview[];
}

function cleanStr(v: CellValue): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/\s+/g, " ").trim();
}

function toNum(v: CellValue): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function normalizePackSize(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(kgs?|gms?|g)\b(.*)$/);
  if (!m) return s;
  const qty = m[1];
  const unitRaw = m[2];
  const rest = m[3].trim();
  const unit = unitRaw.startsWith("kg") ? "kg" : "g";
  return rest ? `${qty} ${unit} ${rest}` : `${qty} ${unit}`;
}

export function normalizeProductBaseName(name: string): string {
  return name
    .replace(/\s+/g, " ")
    .replace(/\s*-\s*/g, " - ")
    .trim()
    .toLowerCase();
}

export function detectBrandAndCategory(
  productName: string,
  section: string
): { brand: string; petType: "DOG" | "CAT" | "ALL"; categoryName: string; ambiguous: boolean } {
  const lower = productName.toLowerCase();
  const secLower = section.toLowerCase();

  let brand = "Unknown";
  if (lower.startsWith("all4pets")) brand = "All4Pets";
  else if (lower.startsWith("vet solution")) brand = "Vet Solution";
  else if (lower.startsWith("gemon")) brand = "Gemon";
  else if (lower.startsWith("special dog")) brand = "Special Dog";
  else if (lower.startsWith("special cat")) brand = "Special Cat";
  else if (lower.startsWith("monge")) brand = "Monge";
  else if (lower.startsWith("simba")) brand = "Simba";
  else if (lower.startsWith("lechat")) brand = "Lechat";
  else if (lower.startsWith("gran bonta")) brand = "Gran Bonta";
  else if (lower.startsWith("b-wild") || lower.startsWith("b wild")) brand = "B-Wild";

  let petType: "DOG" | "CAT" | "ALL" = "ALL";
  let ambiguous = brand === "Unknown";

  if (lower.includes("for cats") || lower.includes("cat ") || secLower.includes("cat")) {
    petType = "CAT";
  } else if (lower.includes("for dogs") || lower.includes("puppy") || lower.includes("dog") || secLower.includes("dog")) {
    petType = "DOG";
  }

  // Flag Vet Solution "Canine - Gastrointestinal For Cats" or generic Vet Solution Dry Range
  if (lower.includes("canine") && lower.includes("for cats")) {
    ambiguous = true;
  } else if (secLower.includes("vet solution") && !lower.includes("dog") && !lower.includes("cat")) {
    // Vet Solution Dry Range has both dog/cat diets without species in name
    ambiguous = true;
    petType = "ALL";
  }

  let categoryName = "Dog Food";
  if (secLower.includes("vet solution")) {
    categoryName = "Veterinary Diet";
  } else if (petType === "CAT") {
    categoryName = "Cat Food";
  } else if (petType === "DOG") {
    categoryName = "Dog Food";
  }

  return { brand, petType, categoryName, ambiguous };
}

export function validateHsn(rawHsnCell: CellValue): { rawHsn: string | null; validHsn: string | null } {
  if (rawHsnCell === null || rawHsnCell === undefined) {
    return { rawHsn: null, validHsn: null };
  }
  const raw =
    typeof rawHsnCell === "number"
      ? String(Math.trunc(rawHsnCell))
      : String(rawHsnCell).trim();
  if (!raw) return { rawHsn: null, validHsn: null };
  if (/^\d{4,8}$/.test(raw)) {
    return { rawHsn: raw, validHsn: raw };
  }
  return { rawHsn: raw, validHsn: null };
}

export function parseMongeCatalog(filePath: string): CatalogImportPreview {
  const sheets = parseXlsFile(filePath);
  const sheet3 = sheets.find((s) => s.name === "Sheet3");
  const sheet1 = sheets.find((s) => s.name === "Sheet1");
  if (!sheet3 || !sheet1) {
    throw new Error("Expected Sheet3 and Sheet1 in MONGE NEW MRP LIST.xls");
  }

  const rows: ParsedCatalogRow[] = [];
  let effectiveDate = "25.11.2026";
  let currentSection = "DOG FOOD";
  let lastProductName = "";

  // Parse Sheet3
  for (let r = 0; r < sheet3.rows.length; r++) {
    const row = sheet3.rows[r];
    const col0 = cleanStr(row[0]);
    const col1 = cleanStr(row[1]);
    const col2 = cleanStr(row[2]);

    if (r === 0 && col0.includes("W.E.F")) {
      const m = col0.match(/W\.E\.F\s+([\d.]+)/i);
      if (m) effectiveDate = m[1];
      continue;
    }

    // Skip table header rows (row 1 and B-Wild sub-headers)
    if (
      col0.toLowerCase().startsWith("sr.") ||
      col1.toLowerCase() === "product name"
    ) {
      continue;
    }

    // Detect section heading rows (text in col0, empty col1 & col2)
    const srNo = toNum(row[0]);
    if (srNo === null && col0 && !col1 && !col2) {
      currentSection = col0;
      continue;
    }

    // Skip completely empty rows
    if (srNo === null && !col1 && !col2) continue;

    const isContinuationRow = !col1;
    const resolvedProductName = col1 || lastProductName;
    if (col1) lastProductName = col1;

    const rawPackSize = col2;
    const normalizedPackSize = normalizePackSize(rawPackSize);
    const shipperPacking = cleanStr(row[4]) || null;
    const { rawHsn, validHsn } = validateHsn(row[5]);
    const rawGst = toNum(row[6]);
    const gstRatePercent =
      rawGst !== null ? Math.round((rawGst <= 1 ? rawGst * 100 : rawGst) * 100) / 100 : null;
    const dp1 = toNum(row[7]);
    const dp2 = toNum(row[8]);
    const mrp = toNum(row[9]);

    const { brand, petType, categoryName, ambiguous } = detectBrandAndCategory(
      resolvedProductName,
      currentSection
    );

    const issues: CatalogValidationIssue[] = [];
    if (!rawHsn) {
      issues.push({ code: "MISSING_HSN", severity: "ERROR", message: "HSN code is missing" });
    } else if (!validHsn) {
      issues.push({
        code: "INVALID_HSN",
        severity: "ERROR",
        message: `Invalid HSN value "${rawHsn}" (looks like packing text, not 4-8 digit HSN)`,
      });
    }
    if (gstRatePercent === null) {
      issues.push({ code: "MISSING_GST", severity: "ERROR", message: "GST rate is missing" });
    }
    if (dp1 === null) {
      issues.push({ code: "MISSING_DP1", severity: "WARNING", message: "First DP column (dp_1) is blank" });
    }
    if (dp2 === null) {
      issues.push({ code: "MISSING_DP2", severity: "WARNING", message: "Second DP column (dp_2) is blank" });
    }
    if (dp1 !== null && dp2 !== null && dp1 > 0 && (dp2 / dp1 > 5 || dp1 / dp2 > 5)) {
      issues.push({
        code: "DP_SPREAD_ANOMALY",
        severity: "WARNING",
        message: `Suspicious spread between dp_1 (${dp1}) and dp_2 (${dp2})`,
      });
    }
    if (
      resolvedProductName.toLowerCase().includes("2.5 kg") &&
      normalizedPackSize === "12 kg"
    ) {
      issues.push({
        code: "NAME_PACK_MISMATCH",
        severity: "WARNING",
        message: `Product name mentions "2.5 Kg" while Pack Size is "${rawPackSize}"`,
      });
    }
    if (ambiguous) {
      issues.push({
        code: "AMBIGUOUS_BRAND_OR_PET_TYPE",
        severity: "WARNING",
        message: `Species/brand classification requires owner confirmation (section: ${currentSection})`,
      });
    }

    rows.push({
      sourceSheet: "Sheet3",
      sourceRow: r + 1,
      srNo,
      section: currentSection,
      rawProductName: col1 || null,
      resolvedProductName,
      isContinuationRow,
      brand,
      petType,
      categoryName,
      rawPackSize,
      normalizedPackSize,
      shipperPacking,
      rawHsn,
      validHsn,
      rawGst,
      gstRatePercent,
      dp1,
      dp2,
      mrp,
      schemeDiscountPct: null,
      newMrp: null,
      importStatus: issues.length > 0 ? "NEEDS_REVIEW" : "STRUCTURALLY_VALID",
      issues,
    });
  }

  // Parse Sheet1 (NEW MRP LIST)
  for (let r = 0; r < sheet1.rows.length; r++) {
    const row = sheet1.rows[r];
    const col0 = cleanStr(row[0]);
    const col1 = cleanStr(row[1]);
    const col2 = cleanStr(row[2]);
    const srNo = toNum(row[0]);

    if (col0.toLowerCase().startsWith("sr.") || col1.toLowerCase() === "product name") {
      continue;
    }
    if (srNo === null || !col1) continue;

    const rawPackSize = col2;
    const normalizedPackSize = normalizePackSize(rawPackSize);
    const shipperPacking = cleanStr(row[3]) || null;
    const rawGst = toNum(row[4]);
    const gstRatePercent =
      rawGst !== null ? Math.round((rawGst <= 1 ? rawGst * 100 : rawGst) * 100) / 100 : null;
    const dp1 = toNum(row[5]);
    const mrp = toNum(row[6]);
    const rawScheme = toNum(row[7]);
    const schemeDiscountPct =
      rawScheme !== null ? Math.round((rawScheme <= 1 ? rawScheme * 100 : rawScheme) * 100) / 100 : null;
    const newMrp = toNum(row[8]);

    const { brand, petType, categoryName, ambiguous } = detectBrandAndCategory(col1, "NEW MRP LIST");
    const issues: CatalogValidationIssue[] = [
      {
        code: "MISSING_HSN",
        severity: "WARNING",
        message: "Sheet1 has no HSN column (must inherit from matching Sheet3 item or owner confirmation)",
      },
    ];
    if (ambiguous) {
      issues.push({
        code: "AMBIGUOUS_BRAND_OR_PET_TYPE",
        severity: "WARNING",
        message: "Species/brand classification requires owner confirmation",
      });
    }
    if (mrp !== null && newMrp !== null && schemeDiscountPct !== null) {
      const discountedMrp = Math.round(mrp * (1 - schemeDiscountPct / 100) * 100) / 100;
      if (newMrp > mrp || Math.abs(newMrp - discountedMrp) > 1) {
        issues.push({
          code: "NEW_MRP_VS_SCHEME_INCONSISTENCY",
          severity: "WARNING",
          message: `NEW MRP (${newMrp}) exceeds MRP (${mrp}) while Scheme Discount is ${schemeDiscountPct}% (MRP less ${schemeDiscountPct}% = ${discountedMrp}); requires supplier/owner clarification`,
        });
      }
    }

    rows.push({
      sourceSheet: "Sheet1",
      sourceRow: r + 1,
      srNo,
      section: "NEW MRP LIST",
      rawProductName: col1,
      resolvedProductName: col1,
      isContinuationRow: false,
      brand,
      petType,
      categoryName,
      rawPackSize,
      normalizedPackSize,
      shipperPacking,
      rawHsn: null,
      validHsn: null,
      rawGst,
      gstRatePercent,
      dp1,
      dp2: null,
      mrp,
      schemeDiscountPct,
      newMrp,
      importStatus: "NEEDS_REVIEW",
      issues,
    });
  }

  // Detect Cross-Sheet Conflicts (Sheet3 vs Sheet1)
  const crossSheetConflicts: CatalogImportPreview["crossSheetConflicts"] = [];
  const sheet3Rows = rows.filter((x) => x.sourceSheet === "Sheet3");
  const sheet1Rows = rows.filter((x) => x.sourceSheet === "Sheet1");

  for (const s1 of sheet1Rows) {
    const s1Key = `${normalizeProductBaseName(s1.resolvedProductName)}::${s1.normalizedPackSize}`;
    const match = sheet3Rows.find(
      (s3) =>
        `${normalizeProductBaseName(s3.resolvedProductName)}::${s3.normalizedPackSize}` === s1Key ||
        (s3.normalizedPackSize === s1.normalizedPackSize &&
          normalizeProductBaseName(s3.resolvedProductName).includes(
            normalizeProductBaseName(s1.resolvedProductName)
          ))
    );
    if (match) {
      s1.importStatus = "CONFLICT";
      s1.issues.push({
        code: "CROSS_SHEET_CONFLICT",
        severity: "WARNING",
        message: `Overlaps with Sheet3 row ${match.sourceRow} (${match.resolvedProductName}) with different DP/MRP`,
      });
      match.importStatus = "CONFLICT";
      match.issues.push({
        code: "CROSS_SHEET_CONFLICT",
        severity: "WARNING",
        message: `Updated in Sheet1 row ${s1.sourceRow} (NEW MRP ${s1.newMrp})`,
      });
      crossSheetConflicts.push({
        productName: s1.resolvedProductName,
        normalizedPackSize: s1.normalizedPackSize,
        sheet3Row: match.sourceRow,
        sheet1Row: s1.sourceRow,
        sheet3Pricing: { dp1: match.dp1, dp2: match.dp2, mrp: match.mrp },
        sheet1Pricing: {
          dp1: s1.dp1,
          mrp: s1.mrp,
          schemeDiscountPct: s1.schemeDiscountPct,
          newMrp: s1.newMrp,
        },
      });
    }
  }

  // Group into unique products + variants
  const groupMap = new Map<string, ProductGroupPreview>();
  for (const row of rows) {
    const key = normalizeProductBaseName(row.resolvedProductName);
    let grp = groupMap.get(key);
    if (!grp) {
      grp = {
        productKey: key,
        productName: row.resolvedProductName,
        brand: row.brand,
        petType: row.petType,
        categoryName: row.categoryName,
        variants: [],
      };
      groupMap.set(key, grp);
    }
    grp.variants.push(row);
  }

  return {
    effectiveDate,
    totalParsedRows: rows.length,
    sheet3RowCount: sheet3Rows.length,
    sheet1RowCount: sheet1Rows.length,
    validRowCount: rows.filter((r) => r.importStatus === "STRUCTURALLY_VALID").length,
    needsReviewCount: rows.filter((r) => r.importStatus === "NEEDS_REVIEW").length,
    conflictCount: rows.filter((r) => r.importStatus === "CONFLICT").length,
    uniqueProductCount: groupMap.size,
    totalVariantCount: rows.length,
    continuationRowCount: rows.filter((r) => r.isContinuationRow).length,
    crossSheetConflicts,
    rows,
    productGroups: Array.from(groupMap.values()),
  };
}
