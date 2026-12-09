import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCodFee,
  calculateCouponDiscount,
  evaluateQuantityDiscounts,
  QuantityDiscountRuleInput,
} from "../lib/pricing";

const baseRules: QuantityDiscountRuleInput[] = [
  {
    id: 1,
    name: "Buy 1 Get 10% Off",
    minQuantity: 1,
    discountType: "PERCENTAGE",
    discountValue: 10,
    minOrderValue: 0,
    maxDiscountAmount: null,
    eligibleProductIds: [],
    eligibleCategorySlugs: [],
    excludedProductIds: [],
    excludedCategorySlugs: [],
    isStackable: false,
    isActive: true,
    priority: 1,
    startDate: null,
    endDate: null,
  },
  {
    id: 2,
    name: "Buy 3 Get 15% Off",
    minQuantity: 3,
    discountType: "PERCENTAGE",
    discountValue: 15,
    minOrderValue: 0,
    maxDiscountAmount: null,
    eligibleProductIds: [],
    eligibleCategorySlugs: [],
    excludedProductIds: [],
    excludedCategorySlugs: [],
    isStackable: false,
    isActive: true,
    priority: 2,
    startDate: null,
    endDate: null,
  },
  {
    id: 3,
    name: "Buy 5 Get 20% Off",
    minQuantity: 5,
    discountType: "PERCENTAGE",
    discountValue: 20,
    minOrderValue: 0,
    maxDiscountAmount: 700,
    eligibleProductIds: [],
    eligibleCategorySlugs: [],
    excludedProductIds: [],
    excludedCategorySlugs: [],
    isStackable: false,
    isActive: true,
    priority: 3,
    startDate: null,
    endDate: null,
  },
];

test("evaluateQuantityDiscounts selects highest non-stackable tier and respects cap", () => {
  const res1 = evaluateQuantityDiscounts(
    [{ productId: 10, categorySlug: "dog-food", quantity: 1, lineTotal: 1000 }],
    1000,
    baseRules
  );
  assert.equal(res1.discountAmount, 100);
  assert.deepEqual(res1.appliedRuleNames, ["Buy 1 Get 10% Off"]);

  const res3 = evaluateQuantityDiscounts(
    [{ productId: 10, categorySlug: "dog-food", quantity: 3, lineTotal: 3000 }],
    3000,
    baseRules
  );
  assert.equal(res3.discountAmount, 450);
  assert.deepEqual(res3.appliedRuleNames, ["Buy 3 Get 15% Off"]);

  // 20% of 4000 = 800, capped at maxDiscountAmount = 700 (beating 15% = 600)
  const res5 = evaluateQuantityDiscounts(
    [{ productId: 10, categorySlug: "dog-food", quantity: 5, lineTotal: 4000 }],
    4000,
    baseRules
  );
  assert.equal(res5.discountAmount, 700);
  assert.deepEqual(res5.appliedRuleNames, ["Buy 5 Get 20% Off"]);
});

test("evaluateQuantityDiscounts respects excluded products and categories", () => {
  const restricted: QuantityDiscountRuleInput[] = [
    {
      ...baseRules[0],
      eligibleCategorySlugs: ["dog-food"],
      excludedProductIds: [99],
    },
  ];
  const res = evaluateQuantityDiscounts(
    [
      { productId: 99, categorySlug: "dog-food", quantity: 2, lineTotal: 1000 },
      { productId: 100, categorySlug: "cat-food", quantity: 2, lineTotal: 1000 },
    ],
    2000,
    restricted
  );
  assert.equal(res.discountAmount, 0);
  assert.equal(res.appliedRuleNames.length, 0);
});

test("calculateCodFee handles fixed, percentage, min/max clamps, and free threshold", () => {
  assert.equal(
    calculateCodFee(400, {
      codChargeEnabled: false,
      codChargeType: "FIXED",
      codFixedFee: 50,
      codPercentageFee: 0,
      codMinFee: null,
      codMaxFee: null,
      codFreeAboveAmount: null,
      codLabel: "COD Fee",
    }),
    0
  );

  assert.equal(
    calculateCodFee(400, {
      codChargeEnabled: true,
      codChargeType: "FIXED",
      codFixedFee: 49,
      codPercentageFee: 0,
      codMinFee: null,
      codMaxFee: null,
      codFreeAboveAmount: 1000,
      codLabel: "COD Fee",
    }),
    49
  );

  // Free above 1000
  assert.equal(
    calculateCodFee(1200, {
      codChargeEnabled: true,
      codChargeType: "FIXED",
      codFixedFee: 49,
      codPercentageFee: 0,
      codMinFee: null,
      codMaxFee: null,
      codFreeAboveAmount: 1000,
      codLabel: "COD Fee",
    }),
    0
  );

  // Percentage 5% of 500 = 25, clamped to min 30
  assert.equal(
    calculateCodFee(500, {
      codChargeEnabled: true,
      codChargeType: "PERCENTAGE",
      codFixedFee: 0,
      codPercentageFee: 5,
      codMinFee: 30,
      codMaxFee: 100,
      codFreeAboveAmount: null,
      codLabel: "COD Fee",
    }),
    30
  );
});

test("calculateCouponDiscount validates active state, expiry, limits, and min order", () => {
  const coupon = {
    id: 1,
    code: "PAW10",
    discountType: "PERCENTAGE",
    discountValue: 10,
    minOrderValue: 500,
    maxDiscountAmount: 150,
    usageLimit: 100,
    usageCount: 5,
    perCustomerUsageLimit: 1,
    startDate: new Date(Date.now() - 86400000),
    endDate: new Date(Date.now() + 86400000),
    isActive: true,
  };

  assert.equal(calculateCouponDiscount(coupon, 300, 0).valid, false);
  assert.equal(calculateCouponDiscount(coupon, 1000, 1).valid, false);

  const okRes = calculateCouponDiscount(coupon, 2000, 0);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.discountAmount, 150);
});
