import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCombinationKey,
  buildVariantDisplayName,
  computeDiscountPercent,
  generateAttributeCombinations,
  parseAttributesJson,
  validateVariantPricing,
} from "../lib/variants";

test("buildCombinationKey canonicalizes key order and case to prevent duplicate combinations", () => {
  const k1 = buildCombinationKey({ Flavour: "Chocolate", Weight: "1 kg" });
  const k2 = buildCombinationKey({ weight: "1 kg", flavour: "CHOCOLATE" });
  assert.equal(k1, "flavour=chocolate|weight=1 kg");
  assert.equal(k1, k2);
});

test("buildVariantDisplayName formats attributes in configured order", () => {
  const label = buildVariantDisplayName(
    { Weight: "500 g", Flavour: "Unflavoured" },
    ["Flavour", "Weight"]
  );
  assert.equal(label, "Unflavoured / 500 g");
});

test("validateVariantPricing enforces positive sellingPrice, MRP >= sellingPrice, and 2-decimal precision", () => {
  assert.equal(validateVariantPricing({ sellingPrice: 0, mrp: 100 }).ok, false);
  assert.equal(validateVariantPricing({ sellingPrice: -10, mrp: 100 }).ok, false);
  assert.equal(validateVariantPricing({ sellingPrice: 500, mrp: 400 }).ok, false);
  assert.equal(validateVariantPricing({ sellingPrice: 100.123, mrp: 200 }).ok, false);
  assert.equal(validateVariantPricing({ sellingPrice: 100, mrp: 200, costPrice: -5 }).ok, false);

  const valid = validateVariantPricing({ sellingPrice: 1499, mrp: 1799, costPrice: 1100 });
  assert.equal(valid.ok, true);
  assert.equal(valid.sellingPrice, 1499);
  assert.equal(valid.mrp, 1799);
  assert.equal(valid.costPrice, 1100);
});

test("computeDiscountPercent calculates rounded discount percentage accurately", () => {
  assert.equal(computeDiscountPercent(2899, 4190), 31);
  assert.equal(computeDiscountPercent(1000, 1000), 0);
  assert.equal(computeDiscountPercent(1000, null), 0);
});

test("generateAttributeCombinations produces Cartesian combinations without duplicates", () => {
  const combos = generateAttributeCombinations([
    { name: "Flavour", values: ["Chicken", "Fish", "Chicken"] },
    { name: "Weight", values: ["1 kg", "3 kg"] },
  ]);
  assert.equal(combos.length, 4);
  assert.deepEqual(combos[0], { Flavour: "Chicken", Weight: "1 kg" });
  assert.deepEqual(combos[3], { Flavour: "Fish", Weight: "3 kg" });
});

test("parseAttributesJson safely handles malformed JSON and trims entries", () => {
  assert.deepEqual(parseAttributesJson("not-json"), {});
  assert.deepEqual(parseAttributesJson('["a","b"]'), {});
  assert.deepEqual(parseAttributesJson('{" Flavour ": " Lamb ", "Empty": ""}'), {
    Flavour: "Lamb",
  });
});
