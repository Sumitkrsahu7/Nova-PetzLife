export type GstPricingMode = "INCLUSIVE" | "EXCLUSIVE";

export interface GstRateConfig {
  hsnCode: string | null;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  pricingMode?: GstPricingMode;
}

export interface GstLineCalculation {
  hsnCode: string | null;
  taxableAmount: number;
  taxRate: number;
  taxAmount: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  grossTotal: number;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isIntraStateSupply(
  recipientState?: string | null,
  supplierState = "Kerala"
): boolean {
  const rec = (recipientState || "").trim().toLowerCase();
  if (!rec) return true; // Local 20 km Kerala delivery default when state omitted
  return rec === supplierState.trim().toLowerCase();
}

export function calculateGstLineItem(params: {
  lineTotal: number;
  config: GstRateConfig | null;
  isIntraState: boolean;
}): GstLineCalculation {
  const { lineTotal, config, isIntraState } = params;
  if (!config) {
    const clean = round2(Math.max(0, lineTotal));
    return {
      hsnCode: null,
      taxableAmount: clean,
      taxRate: 0,
      taxAmount: 0,
      cgstRate: 0,
      sgstRate: 0,
      igstRate: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      grossTotal: clean,
    };
  }

  const mode: GstPricingMode = config.pricingMode === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE";
  const cgstR = isIntraState ? Math.max(0, Number(config.cgstRate || 0)) : 0;
  const sgstR = isIntraState ? Math.max(0, Number(config.sgstRate || 0)) : 0;
  const combinedIntra = round2(cgstR + sgstR);
  const igstR = isIntraState
    ? 0
    : Math.max(0, Number(config.igstRate || 0) || round2(Number(config.cgstRate || 0) + Number(config.sgstRate || 0)));

  const totalRate = isIntraState ? combinedIntra : igstR;

  let taxableAmount: number;
  let taxAmount: number;
  let grossTotal: number;

  if (totalRate <= 0) {
    taxableAmount = round2(Math.max(0, lineTotal));
    taxAmount = 0;
    grossTotal = taxableAmount;
  } else if (mode === "EXCLUSIVE") {
    taxableAmount = round2(Math.max(0, lineTotal));
    taxAmount = round2((taxableAmount * totalRate) / 100);
    grossTotal = round2(taxableAmount + taxAmount);
  } else {
    grossTotal = round2(Math.max(0, lineTotal));
    taxableAmount = round2(grossTotal / (1 + totalRate / 100));
    taxAmount = round2(grossTotal - taxableAmount);
  }

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (isIntraState && totalRate > 0) {
    cgstAmount = round2((taxAmount * cgstR) / totalRate);
    sgstAmount = round2(taxAmount - cgstAmount);
  } else if (!isIntraState) {
    igstAmount = taxAmount;
  }

  return {
    hsnCode: config.hsnCode || null,
    taxableAmount,
    taxRate: totalRate,
    taxAmount,
    cgstRate: cgstR,
    sgstRate: sgstR,
    igstRate: igstR,
    cgstAmount,
    sgstAmount,
    igstAmount,
    grossTotal,
  };
}

export function calculateProfitMetrics(params: {
  netRevenueExclGst: number;
  purchaseCost: number;
}): {
  grossProfit: number;
  grossMarginPct: number;
  markupPct: number;
} {
  const rev = round2(params.netRevenueExclGst);
  const cost = round2(params.purchaseCost);
  const grossProfit = round2(rev - cost);
  const grossMarginPct = rev > 0 ? round2((grossProfit / rev) * 100) : 0;
  const markupPct = cost > 0 ? round2((grossProfit / cost) * 100) : 0;
  return { grossProfit, grossMarginPct, markupPct };
}

export function resolveInvoiceDocumentType(
  taxTotal: number,
  storeGstin?: string | null
): "TAX_INVOICE" | "ORDER_RECEIPT" {
  const hasGstin = Boolean((storeGstin || "").trim());
  return taxTotal > 0 && hasGstin ? "TAX_INVOICE" : "ORDER_RECEIPT";
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const needsPrefix = /^[=+\-@\t\r]/.test(str);
  const safe = needsPrefix ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
