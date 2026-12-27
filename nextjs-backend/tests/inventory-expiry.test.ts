import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyBatchExpiry,
  computeInventoryStatus,
  toUtcDateOnly,
  validateBatchDates,
} from "../lib/inventory-batches";
import { filterAndSortInventory } from "../../admin/src/app/pages/inventory/inventory-filter.util";

test("validateBatchDates accepts valid dates and rejects invalid or inverted dates", () => {
  const okRes = validateBatchDates("2026-01-01", "2027-02-15");
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.mfg, "2026-01-01");
    assert.equal(okRes.expiry, "2027-02-15");
  }

  const noMfg = validateBatchDates(null, "2027-02-15");
  assert.equal(noMfg.ok, true);

  const inverted = validateBatchDates("2027-05-01", "2027-02-15");
  assert.equal(inverted.ok, false);

  const badCalendar = validateBatchDates(null, "2026-02-30");
  assert.equal(badCalendar.ok, false);

  const missingExp = validateBatchDates("2026-01-01", "");
  assert.equal(missingExp.ok, false);
});

test("toUtcDateOnly normalizes Date and YYYY-MM-DD strings", () => {
  assert.equal(toUtcDateOnly("2027-02-15"), "2027-02-15");
  assert.equal(toUtcDateOnly(new Date("2027-02-15T23:59:59Z")), "2027-02-15");
  assert.equal(toUtcDateOnly("not-a-date"), null);
});

test("classifyBatchExpiry covers 90/60/30/7/0-day thresholds, expired, and healthy", () => {
  const today = "2026-12-27";
  assert.equal(classifyBatchExpiry("2026-12-26", today).alertType, "EXPIRED");
  assert.equal(classifyBatchExpiry("2026-12-26", today).isExpired, true);
  assert.equal(classifyBatchExpiry("2026-12-27", today).alertType, "EXPIRY_TODAY");
  assert.equal(classifyBatchExpiry("2027-01-03", today).alertType, "EXPIRY_7D");
  assert.equal(classifyBatchExpiry("2027-01-26", today).alertType, "EXPIRY_30D");
  assert.equal(classifyBatchExpiry("2027-02-25", today).alertType, "EXPIRY_60D");
  assert.equal(classifyBatchExpiry("2027-03-27", today).alertType, "EXPIRY_90D");
  assert.equal(classifyBatchExpiry("2027-06-01", today).alertType, "HEALTHY");
});

test("computeInventoryStatus distinguishes IN_STOCK, LOW_STOCK, CRITICAL, and OUT_OF_STOCK", () => {
  assert.equal(computeInventoryStatus(0, 10, 2), "OUT_OF_STOCK");
  assert.equal(computeInventoryStatus(2, 10, 2), "CRITICAL");
  assert.equal(computeInventoryStatus(4, 10, 2), "LOW_STOCK");
  assert.equal(computeInventoryStatus(11, 10, 2), "IN_STOCK");
});

test("filterAndSortInventory supports healthFilter (LOW_STOCK, OUT_OF_STOCK, EXPIRING_SOON, EXPIRED, HEALTHY)", () => {
  const items = [
    {
      id: 1,
      productId: 101,
      productName: "Healthy Food",
      sku: "H1",
      brandName: "BrandA",
      categoryName: "Food",
      availableStock: 20,
      reservedStock: 0,
      minThreshold: 5,
      isLowStock: false,
      daysUntilExpiry: 150,
      expiredBatchCount: 0,
    },
    {
      id: 2,
      productId: 102,
      productName: "Low Stock Food",
      sku: "L1",
      brandName: "BrandA",
      categoryName: "Food",
      availableStock: 3,
      reservedStock: 0,
      minThreshold: 5,
      isLowStock: true,
      daysUntilExpiry: 45,
      expiredBatchCount: 0,
    },
    {
      id: 3,
      productId: 103,
      productName: "Expired Batch Treat",
      sku: "E1",
      brandName: "BrandB",
      categoryName: "Treats",
      availableStock: 0,
      reservedStock: 0,
      minThreshold: 5,
      isLowStock: true,
      daysUntilExpiry: null,
      expiredBatchCount: 1,
    },
  ];

  const baseState = {
    selectedBrand: "ALL",
    selectedCategory: "ALL",
    searchQuery: "",
    showLowStockOnly: false,
    sortBy: "stock-asc" as const,
  };

  assert.deepEqual(
    filterAndSortInventory(items, { ...baseState, healthFilter: "LOW_STOCK" }).map((i) => i.id),
    [2]
  );
  assert.deepEqual(
    filterAndSortInventory(items, { ...baseState, healthFilter: "OUT_OF_STOCK" }).map((i) => i.id),
    [3]
  );
  assert.deepEqual(
    filterAndSortInventory(items, { ...baseState, healthFilter: "EXPIRING_SOON" }).map((i) => i.id),
    [2]
  );
  assert.deepEqual(
    filterAndSortInventory(items, { ...baseState, healthFilter: "EXPIRED" }).map((i) => i.id),
    [3]
  );
  assert.deepEqual(
    filterAndSortInventory(items, { ...baseState, healthFilter: "HEALTHY" }).map((i) => i.id),
    [1]
  );
});
