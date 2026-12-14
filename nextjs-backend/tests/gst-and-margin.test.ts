import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateGstLineItem,
  calculateProfitMetrics,
  isIntraStateSupply,
  resolveInvoiceDocumentType,
  sanitizeCsvCell,
} from "../lib/gst";

test("isIntraStateSupply detects Kerala intra-state vs inter-state", () => {
  assert.equal(isIntraStateSupply("Kerala"), true);
  assert.equal(isIntraStateSupply("  kerala "), true);
  assert.equal(isIntraStateSupply("Karnataka"), false);
  assert.equal(isIntraStateSupply(""), true);
});

test("calculateGstLineItem splits intra-state inclusive 18% into 9% CGST + 9% SGST", () => {
  const res = calculateGstLineItem({
    lineTotal: 1180,
    config: {
      hsnCode: "2309",
      cgstRate: 9,
      sgstRate: 9,
      igstRate: 18,
      pricingMode: "INCLUSIVE",
    },
    isIntraState: true,
  });

  assert.equal(res.hsnCode, "2309");
  assert.equal(res.taxableAmount, 1000);
  assert.equal(res.taxAmount, 180);
  assert.equal(res.cgstAmount, 90);
  assert.equal(res.sgstAmount, 90);
  assert.equal(res.igstAmount, 0);
  assert.equal(res.grossTotal, 1180);
});

test("calculateGstLineItem applies inter-state IGST and supports 12% rate", () => {
  const res = calculateGstLineItem({
    lineTotal: 1120,
    config: {
      hsnCode: "4201",
      cgstRate: 6,
      sgstRate: 6,
      igstRate: 12,
      pricingMode: "INCLUSIVE",
    },
    isIntraState: false,
  });

  assert.equal(res.taxableAmount, 1000);
  assert.equal(res.taxAmount, 120);
  assert.equal(res.cgstAmount, 0);
  assert.equal(res.sgstAmount, 0);
  assert.equal(res.igstAmount, 120);
});

test("calculateGstLineItem supports tax-exclusive pricing and null config without inventing HSN", () => {
  const exclusive = calculateGstLineItem({
    lineTotal: 500,
    config: {
      hsnCode: "3305",
      cgstRate: 9,
      sgstRate: 9,
      igstRate: 18,
      pricingMode: "EXCLUSIVE",
    },
    isIntraState: true,
  });
  assert.equal(exclusive.taxableAmount, 500);
  assert.equal(exclusive.taxAmount, 90);
  assert.equal(exclusive.grossTotal, 590);

  const unconfigured = calculateGstLineItem({
    lineTotal: 250,
    config: null,
    isIntraState: true,
  });
  assert.equal(unconfigured.hsnCode, null);
  assert.equal(unconfigured.taxRate, 0);
  assert.equal(unconfigured.taxAmount, 0);
});

test("calculateProfitMetrics distinguishes Gross Margin % from Markup %", () => {
  const m = calculateProfitMetrics({
    netRevenueExclGst: 1000,
    purchaseCost: 750,
  });
  assert.equal(m.grossProfit, 250);
  assert.equal(m.grossMarginPct, 25);
  assert.equal(m.markupPct, 33.33);
});

test("resolveInvoiceDocumentType requires both positive tax and non-blank STORE_GSTIN", () => {
  assert.equal(resolveInvoiceDocumentType(180, "32AAAAA0000A1Z5"), "TAX_INVOICE");
  assert.equal(resolveInvoiceDocumentType(180, ""), "ORDER_RECEIPT");
  assert.equal(resolveInvoiceDocumentType(180, "   "), "ORDER_RECEIPT");
  assert.equal(resolveInvoiceDocumentType(180, null), "ORDER_RECEIPT");
  assert.equal(resolveInvoiceDocumentType(0, "32AAAAA0000A1Z5"), "ORDER_RECEIPT");
});

test("sanitizeCsvCell neutralizes CSV formula injection prefixes", () => {
  assert.equal(sanitizeCsvCell("=CMD()"), "\"'=CMD()\"");
  assert.equal(sanitizeCsvCell("+1+1"), "\"'+1+1\"");
  assert.equal(sanitizeCsvCell("-100"), "\"'-100\"");
  assert.equal(sanitizeCsvCell("@SUM(A1:A2)"), "\"'@SUM(A1:A2)\"");
  assert.equal(sanitizeCsvCell("ORD-123"), "\"ORD-123\"");
});
