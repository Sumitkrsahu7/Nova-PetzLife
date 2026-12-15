import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCodFee,
  calculateCouponDiscount,
  evaluateCouponForCart,
  evaluateQuantityDiscounts,
  QuantityDiscountRuleInput,
} from "../lib/pricing";
import { calculateGstLineItem } from "../lib/gst";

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

const sampleCartItems = [
  { productId: 1, productName: "Dog Food", categoryId: 10, categorySlug: "dog-food", quantity: 1, lineTotal: 600 },
  { productId: 2, productName: "Cat Toy", categoryId: 20, categorySlug: "cat-toys", quantity: 1, lineTotal: 200 },
  { productId: 3, productName: "Pet Shampoo", categoryId: 30, categorySlug: "grooming", quantity: 1, lineTotal: 300 },
];

const baseCoupon = {
  id: 99,
  code: "WELCOME03",
  discountType: "PERCENTAGE",
  discountValue: 10,
  minOrderValue: 500,
  maxDiscountAmount: null,
  categoryId: null,
  categoryName: null,
  firstOrderOnly: false,
  usageLimit: 100,
  usageCount: 0,
  perCustomerUsageLimit: 1,
  startDate: new Date(Date.now() - 86400000),
  endDate: new Date(Date.now() + 86400000),
  isActive: true,
};

test("evaluateCouponForCart covers all 20 coupon engine scenarios", () => {
  // 1. Valid percentage coupon across mixed cart (600+200+300=1100 -> 60+20+30=110)
  const pct = evaluateCouponForCart(baseCoupon, sampleCartItems);
  assert.equal(pct.valid, true);
  assert.equal(pct.discountAmount, 110);
  assert.deepEqual(pct.lineAllocations.map((a) => a.discountAmount), [60, 20, 30]);

  // 2. Valid fixed discount coupon allocated proportionally (110 across 600,200,300 -> 60,20,30)
  const fix = evaluateCouponForCart({ ...baseCoupon, discountType: "FIXED", discountValue: 110 }, sampleCartItems);
  assert.equal(fix.valid, true);
  assert.equal(fix.discountAmount, 110);
  assert.deepEqual(fix.lineAllocations.map((a) => a.discountAmount), [60, 20, 30]);

  // 3 & 4. Min order requirement met vs not met
  assert.equal(evaluateCouponForCart({ ...baseCoupon, minOrderValue: 1100 }, sampleCartItems).valid, true);
  const notMet = evaluateCouponForCart({ ...baseCoupon, minOrderValue: 1200 }, sampleCartItems);
  assert.equal(notMet.valid, false);
  assert.ok(notMet.message.includes("1200"));

  // 5 & 6. Category-specific coupon & mixed-category cart (only Dog Food = 600 -> 60)
  const catCoupon = { ...baseCoupon, categoryId: 10, categoryName: "Dog Food" };
  const catRes = evaluateCouponForCart(catCoupon, sampleCartItems);
  assert.equal(catRes.valid, true);
  assert.equal(catRes.eligibleSubtotal, 600);
  assert.equal(catRes.discountAmount, 60);
  assert.deepEqual(catRes.lineAllocations.map((a) => a.discountAmount), [60, 0, 0]);

  // Category min order evaluated on eligible subtotal only (600 < 700 -> fail even though cart is 1100)
  assert.equal(evaluateCouponForCart({ ...catCoupon, minOrderValue: 700 }, sampleCartItems).valid, false);

  // 7. Expired coupon
  assert.equal(evaluateCouponForCart({ ...baseCoupon, endDate: new Date(Date.now() - 1000) }, sampleCartItems).valid, false);

  // 8. Inactive coupon
  assert.equal(evaluateCouponForCart({ ...baseCoupon, isActive: false }, sampleCartItems).valid, false);

  // 9. Maximum discount cap
  const capped = evaluateCouponForCart({ ...baseCoupon, discountValue: 50, maxDiscountAmount: 200 }, sampleCartItems);
  assert.equal(capped.valid, true);
  assert.equal(capped.discountAmount, 200);

  // 10. Global usage limit
  assert.equal(evaluateCouponForCart({ ...baseCoupon, usageLimit: 10, usageCount: 10 }, sampleCartItems).valid, false);

  // 11. Per-customer usage limit
  assert.equal(evaluateCouponForCart(baseCoupon, sampleCartItems, { customerUsageCount: 1 }).valid, false);

  // 12. First-order-only coupon
  assert.equal(evaluateCouponForCart({ ...baseCoupon, firstOrderOnly: true }, sampleCartItems, { customerCompletedOrdersCount: 1 }).valid, false);
  assert.equal(evaluateCouponForCart({ ...baseCoupon, firstOrderOnly: true }, sampleCartItems, { customerCompletedOrdersCount: 0 }).valid, true);

  // 13, 14, 15. Quantity change & product removal re-evaluation
  const doubledDogFood = [{ ...sampleCartItems[0], quantity: 2, lineTotal: 1200 }, sampleCartItems[1]];
  assert.equal(evaluateCouponForCart(catCoupon, doubledDogFood).discountAmount, 120);
  const removedDogFood = [sampleCartItems[1], sampleCartItems[2]];
  assert.equal(evaluateCouponForCart(catCoupon, removedDogFood).valid, false);

  // 16. Empty cart
  assert.equal(evaluateCouponForCart(baseCoupon, []).valid, false);

  // 17. Fixed discount exceeding eligible subtotal is clamped to eligible subtotal
  const overFixed = evaluateCouponForCart({ ...catCoupon, discountType: "FIXED", discountValue: 999 }, sampleCartItems);
  assert.equal(overFixed.valid, true);
  assert.equal(overFixed.discountAmount, 600);

  // 18. Fractional rounding deterministic (100 split across 3 equal 333.33 lines -> sum = 100.00)
  const threeEqual = [
    { productId: 1, categoryId: 10, quantity: 1, lineTotal: 333.33 },
    { productId: 2, categoryId: 10, quantity: 1, lineTotal: 333.33 },
    { productId: 3, categoryId: 10, quantity: 1, lineTotal: 333.34 },
  ];
  const fracRes = evaluateCouponForCart({ ...baseCoupon, discountType: "FIXED", discountValue: 100 }, threeEqual);
  const allocSum = Math.round(fracRes.lineAllocations.reduce((s, a) => s + a.discountAmount, 0) * 100) / 100;
  assert.equal(allocSum, 100);

  // 19 & 20. No category restriction vs non-matching category
  assert.equal(evaluateCouponForCart(baseCoupon, sampleCartItems).valid, true);
  assert.equal(evaluateCouponForCart({ ...baseCoupon, categoryId: 999, categoryName: "Bird" }, sampleCartItems).valid, false);
});

test("calculateGstLineItem covers all 10 GST scenarios", () => {
  const gst18Incl = { hsnCode: "2309", cgstRate: 9, sgstRate: 9, igstRate: 18, pricingMode: "INCLUSIVE" as const };
  const gst12Excl = { hsnCode: "4201", cgstRate: 6, sgstRate: 6, igstRate: 12, pricingMode: "EXCLUSIVE" as const };

  // 1. GST-inclusive product (1180 -> taxable 1000, tax 180)
  const incl = calculateGstLineItem({ lineTotal: 1180, config: gst18Incl, isIntraState: true });
  assert.equal(incl.taxableAmount, 1000);
  assert.equal(incl.taxAmount, 180);
  assert.equal(incl.cgstAmount, 90);
  assert.equal(incl.sgstAmount, 90);

  // 2. GST-exclusive product (1000 -> taxable 1000, tax 120, gross 1120)
  const excl = calculateGstLineItem({ lineTotal: 1000, config: gst12Excl, isIntraState: true });
  assert.equal(excl.taxableAmount, 1000);
  assert.equal(excl.taxAmount, 120);
  assert.equal(excl.grossTotal, 1120);

  // 3. Different GST rates in one cart (18% + 12%)
  assert.notEqual(incl.taxRate, excl.taxRate);

  // 4. Percentage coupon with GST (10% off 1180 = 1062 -> taxable 900, tax 162)
  const pctAfter = calculateGstLineItem({ lineTotal: 1062, config: gst18Incl, isIntraState: true });
  assert.equal(pctAfter.taxableAmount, 900);
  assert.equal(pctAfter.taxAmount, 162);

  // 5. Fixed discount with GST (100 off 1000 excl = 900 -> tax 108, gross 1008)
  const fixAfter = calculateGstLineItem({ lineTotal: 900, config: gst12Excl, isIntraState: true });
  assert.equal(fixAfter.taxAmount, 108);
  assert.equal(fixAfter.grossTotal, 1008);

  // 6. Category-restricted discount with GST (item 1 discounted, item 2 unchanged)
  const cEval = evaluateCouponForCart({ ...baseCoupon, categoryId: 10, categoryName: "Dog Food" }, sampleCartItems);
  const line1Gst = calculateGstLineItem({ lineTotal: cEval.lineAllocations[0].discountedLineTotal, config: gst18Incl, isIntraState: true });
  const line2Gst = calculateGstLineItem({ lineTotal: cEval.lineAllocations[1].discountedLineTotal, config: gst12Excl, isIntraState: true });
  assert.equal(line1Gst.grossTotal, 540);
  assert.equal(line2Gst.taxableAmount, 200);

  // 7. GST rounding (cgst + sgst == taxAmount)
  const oddGst = calculateGstLineItem({ lineTotal: 333.33, config: gst18Incl, isIntraState: true });
  assert.equal(Math.round((oddGst.cgstAmount + oddGst.sgstAmount) * 100) / 100, oddGst.taxAmount);

  // 8 & 9. Delivery & COD charges remain separate from product GST calculation
  const cod = calculateCodFee(line1Gst.grossTotal, {
    codChargeEnabled: true, codChargeType: "FIXED", codFixedFee: 30, codPercentageFee: 0,
    codMinFee: null, codMaxFee: null, codFreeAboveAmount: null, codLabel: "COD Fee",
  });
  assert.equal(cod, 30);

  // 10. Inter-state IGST calculation
  const igst = calculateGstLineItem({ lineTotal: 1000, config: gst12Excl, isIntraState: false });
  assert.equal(igst.igstAmount, 120);
  assert.equal(igst.cgstAmount, 0);
});
