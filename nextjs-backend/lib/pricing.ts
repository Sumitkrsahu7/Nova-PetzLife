export interface EvaluableCartItem {
  productId: number;
  categorySlug: string | null;
  quantity: number;
  lineTotal: number;
}

export interface QuantityDiscountRuleInput {
  id: number;
  name: string;
  minQuantity: number;
  discountType: string; // PERCENTAGE | FIXED
  discountValue: number;
  minOrderValue: number;
  maxDiscountAmount: number | null;
  eligibleProductIds: number[];
  eligibleCategorySlugs: string[];
  excludedProductIds: number[];
  excludedCategorySlugs: string[];
  isStackable: boolean;
  isActive: boolean;
  priority: number;
  startDate: Date | string | null;
  endDate: Date | string | null;
}

export interface QuantityDiscountResult {
  discountAmount: number;
  appliedRuleNames: string[];
  totalEligibleQuantity: number;
}

export interface PaymentPricingInput {
  codChargeEnabled: boolean;
  codChargeType: string; // FIXED | PERCENTAGE
  codFixedFee: number;
  codPercentageFee: number;
  codMinFee: number | null;
  codMaxFee: number | null;
  codFreeAboveAmount: number | null;
  codLabel: string;
}

export interface CouponInput {
  id: number;
  code: string;
  discountType: string; // PERCENTAGE | FIXED
  discountValue: number;
  minOrderValue: number | null;
  maxDiscountAmount: number | null;
  categoryId?: number | null;
  categoryName?: string | null;
  firstOrderOnly?: boolean;
  usageLimit: number | null;
  usageCount: number;
  perCustomerUsageLimit: number | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
  isActive: boolean;
}

export interface CouponCartItemInput {
  cartItemId?: number;
  productId: number;
  productName?: string;
  categoryId: number | null;
  categorySlug?: string | null;
  quantity: number;
  lineTotal: number;
}

export interface CouponLineAllocation {
  productId: number;
  cartItemId?: number;
  eligible: boolean;
  lineTotal: number;
  discountAmount: number;
  discountedLineTotal: number;
}

export interface CouponCartEvaluation {
  valid: boolean;
  discountAmount: number;
  eligibleSubtotal: number;
  eligibleProductIds: number[];
  lineAllocations: CouponLineAllocation[];
  message: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isWithinDateWindow(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (start && new Date(start).getTime() > nowMs) return false;
  if (end && new Date(end).getTime() < nowMs) return false;
  return true;
}

function isItemEligible(
  item: EvaluableCartItem,
  rule: QuantityDiscountRuleInput
): boolean {
  if (rule.excludedProductIds.includes(item.productId)) return false;
  if (
    item.categorySlug &&
    rule.excludedCategorySlugs.includes(item.categorySlug)
  ) {
    return false;
  }

  const hasProductFilter = rule.eligibleProductIds.length > 0;
  const hasCategoryFilter = rule.eligibleCategorySlugs.length > 0;
  if (!hasProductFilter && !hasCategoryFilter) return true;

  const productMatch =
    hasProductFilter && rule.eligibleProductIds.includes(item.productId);
  const categoryMatch =
    hasCategoryFilter &&
    Boolean(item.categorySlug) &&
    rule.eligibleCategorySlugs.includes(item.categorySlug!);

  return productMatch || categoryMatch;
}

export function evaluateQuantityDiscounts(
  items: EvaluableCartItem[],
  subtotal: number,
  rules: QuantityDiscountRuleInput[],
  nowMs = Date.now()
): QuantityDiscountResult {
  if (items.length === 0 || subtotal <= 0 || rules.length === 0) {
    return {
      discountAmount: 0,
      appliedRuleNames: [],
      totalEligibleQuantity: 0,
    };
  }

  const matched: {
    rule: QuantityDiscountRuleInput;
    discount: number;
    eligibleQty: number;
  }[] = [];

  for (const rule of rules) {
    if (!rule.isActive) continue;
    if (!isWithinDateWindow(rule.startDate, rule.endDate, nowMs)) continue;
    if (rule.minOrderValue > 0 && subtotal < rule.minOrderValue) continue;

    const eligibleItems = items.filter((it) => isItemEligible(it, rule));
    const eligibleQty = eligibleItems.reduce((sum, it) => sum + it.quantity, 0);
    if (eligibleQty < rule.minQuantity) continue;

    const eligibleSubtotal = eligibleItems.reduce(
      (sum, it) => sum + it.lineTotal,
      0
    );
    if (eligibleSubtotal <= 0) continue;

    let discount =
      rule.discountType.toUpperCase() === "PERCENTAGE"
        ? (eligibleSubtotal * rule.discountValue) / 100
        : rule.discountValue;

    if (rule.maxDiscountAmount !== null && rule.maxDiscountAmount > 0) {
      discount = Math.min(discount, rule.maxDiscountAmount);
    }
    discount = round2(Math.min(discount, eligibleSubtotal));

    if (discount > 0) {
      matched.push({ rule, discount, eligibleQty });
    }
  }

  if (matched.length === 0) {
    return {
      discountAmount: 0,
      appliedRuleNames: [],
      totalEligibleQuantity: 0,
    };
  }

  // Separate stackable vs non-stackable rules; pick best non-stackable or sum stackables
  const stackable = matched.filter((m) => m.rule.isStackable);
  const nonStackable = matched.filter((m) => !m.rule.isStackable);

  if (nonStackable.length > 0 && stackable.length === 0) {
    nonStackable.sort((a, b) => {
      if (b.discount !== a.discount) return b.discount - a.discount;
      return b.rule.priority - a.rule.priority;
    });
    const best = nonStackable[0];
    return {
      discountAmount: best.discount,
      appliedRuleNames: [best.rule.name],
      totalEligibleQuantity: best.eligibleQty,
    };
  }

  const stackSum = round2(
    Math.min(
      subtotal,
      stackable.reduce((s, m) => s + m.discount, 0)
    )
  );
  const bestNonStack =
    nonStackable.length > 0
      ? nonStackable.sort((a, b) => b.discount - a.discount)[0]
      : null;

  if (bestNonStack && bestNonStack.discount > stackSum) {
    return {
      discountAmount: bestNonStack.discount,
      appliedRuleNames: [bestNonStack.rule.name],
      totalEligibleQuantity: bestNonStack.eligibleQty,
    };
  }

  return {
    discountAmount: stackSum,
    appliedRuleNames: stackable.map((m) => m.rule.name),
    totalEligibleQuantity: Math.max(...stackable.map((m) => m.eligibleQty)),
  };
}

export function calculateCodFee(
  basePayable: number,
  config: PaymentPricingInput
): number {
  if (!config.codChargeEnabled || basePayable <= 0) return 0;
  if (
    config.codFreeAboveAmount !== null &&
    config.codFreeAboveAmount > 0 &&
    basePayable >= config.codFreeAboveAmount
  ) {
    return 0;
  }

  let fee =
    config.codChargeType.toUpperCase() === "PERCENTAGE"
      ? (basePayable * config.codPercentageFee) / 100
      : config.codFixedFee;

  if (config.codMinFee !== null && config.codMinFee > 0) {
    fee = Math.max(fee, config.codMinFee);
  }
  if (config.codMaxFee !== null && config.codMaxFee > 0) {
    fee = Math.min(fee, config.codMaxFee);
  }

  return round2(Math.max(0, fee));
}

export function calculateCouponDiscount(
  coupon: CouponInput,
  subtotal: number,
  customerUsageCount = 0,
  nowMs = Date.now()
): { valid: boolean; discountAmount: number; message: string } {
  if (!coupon.isActive) {
    return { valid: false, discountAmount: 0, message: "Coupon is inactive" };
  }
  if (!isWithinDateWindow(coupon.startDate, coupon.endDate, nowMs)) {
    return {
      valid: false,
      discountAmount: 0,
      message: "Coupon is expired or not yet active",
    };
  }
  if (
    coupon.usageLimit !== null &&
    coupon.usageCount >= coupon.usageLimit
  ) {
    return {
      valid: false,
      discountAmount: 0,
      message: "Coupon usage limit reached",
    };
  }
  if (
    coupon.perCustomerUsageLimit !== null &&
    customerUsageCount >= coupon.perCustomerUsageLimit
  ) {
    return {
      valid: false,
      discountAmount: 0,
      message: "You have already used this coupon the maximum number of times",
    };
  }
  if (coupon.minOrderValue !== null && subtotal < coupon.minOrderValue) {
    return {
      valid: false,
      discountAmount: 0,
      message: `Minimum order value of ₹${coupon.minOrderValue} required`,
    };
  }

  let discount =
    coupon.discountType.toUpperCase() === "PERCENTAGE"
      ? (subtotal * coupon.discountValue) / 100
      : coupon.discountValue;

  if (coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount > 0) {
    discount = Math.min(discount, coupon.maxDiscountAmount);
  }
  discount = round2(Math.min(discount, subtotal));

  return {
    valid: true,
    discountAmount: discount,
    message: "Coupon applied successfully",
  };
}

function allocatePaiseProportionally(
  items: Array<{ idx: number; paise: number }>,
  targetPaise: number
): Map<number, number> {
  const result = new Map<number, number>();
  if (items.length === 0 || targetPaise <= 0) return result;
  const totalPaise = items.reduce((s, it) => s + it.paise, 0);
  if (totalPaise <= 0) return result;

  const clampedTarget = Math.min(targetPaise, totalPaise);
  const parts = items.map((it) => {
    const exact = (it.paise * clampedTarget) / totalPaise;
    const base = Math.min(it.paise, Math.floor(exact));
    return { idx: it.idx, max: it.paise, base, rem: exact - base };
  });

  const allocated = parts.reduce((s, p) => s + p.base, 0);
  let remaining = clampedTarget - allocated;
  parts.sort((a, b) => b.rem - a.rem || a.idx - b.idx);

  for (let i = 0; i < parts.length && remaining > 0; i++) {
    if (parts[i].base < parts[i].max) {
      parts[i].base += 1;
      remaining -= 1;
    }
  }

  for (const p of parts) {
    result.set(p.idx, p.base);
  }
  return result;
}

export function evaluateCouponForCart(
  coupon: CouponInput,
  items: CouponCartItemInput[],
  options: {
    customerUsageCount?: number;
    customerCompletedOrdersCount?: number;
    nowMs?: number;
  } = {}
): CouponCartEvaluation {
  const {
    customerUsageCount = 0,
    customerCompletedOrdersCount = 0,
    nowMs = Date.now(),
  } = options;

  const emptyAllocations: CouponLineAllocation[] = items.map((it) => ({
    productId: it.productId,
    cartItemId: it.cartItemId,
    eligible: false,
    lineTotal: round2(it.lineTotal),
    discountAmount: 0,
    discountedLineTotal: round2(it.lineTotal),
  }));

  if (items.length === 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "Your cart is empty",
    };
  }
  if (!coupon.isActive) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "This coupon is currently inactive",
    };
  }
  if (coupon.startDate && new Date(coupon.startDate).getTime() > nowMs) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "This coupon is not active yet",
    };
  }
  if (coupon.endDate && new Date(coupon.endDate).getTime() < nowMs) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "This coupon has expired",
    };
  }
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "This coupon has reached its usage limit",
    };
  }
  if (
    coupon.perCustomerUsageLimit !== null &&
    customerUsageCount >= coupon.perCustomerUsageLimit
  ) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "You have already used this coupon",
    };
  }
  if (coupon.firstOrderOnly && customerCompletedOrdersCount > 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: "This coupon is valid only on your first order",
    };
  }

  const hasCatRestriction =
    coupon.categoryId !== null && coupon.categoryId !== undefined;
  const eligibleFlags = items.map((it) =>
    hasCatRestriction ? it.categoryId === coupon.categoryId : true
  );
  const eligibleIndices = items
    .map((_, idx) => idx)
    .filter((idx) => eligibleFlags[idx]);

  if (eligibleIndices.length === 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      eligibleProductIds: [],
      lineAllocations: emptyAllocations,
      message: coupon.categoryName
        ? `This coupon is valid only on ${coupon.categoryName} products`
        : "No eligible products in your cart for this coupon",
    };
  }

  const eligibleSubtotalPaise = eligibleIndices.reduce(
    (s, idx) => s + Math.max(0, Math.round(items[idx].lineTotal * 100)),
    0
  );
  const eligibleSubtotal = round2(eligibleSubtotalPaise / 100);

  if (coupon.minOrderValue !== null && eligibleSubtotal < coupon.minOrderValue) {
    const shortfall = round2(coupon.minOrderValue - eligibleSubtotal);
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      eligibleProductIds: eligibleIndices.map((idx) => items[idx].productId),
      lineAllocations: emptyAllocations,
      message: `Add eligible products worth ₹${coupon.minOrderValue} or more to unlock this offer (₹${shortfall} more needed)`,
    };
  }

  const isPct = coupon.discountType.toUpperCase() === "PERCENTAGE";
  const maxCapPaise =
    coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount > 0
      ? Math.round(coupon.maxDiscountAmount * 100)
      : null;

  let allocMap: Map<number, number>;
  if (isPct) {
    const rawPerLine = eligibleIndices.map((idx) => {
      const linePaise = Math.max(0, Math.round(items[idx].lineTotal * 100));
      const discPaise = Math.min(
        linePaise,
        Math.round((linePaise * coupon.discountValue) / 100)
      );
      return { idx, linePaise, discPaise };
    });
    const rawTotal = rawPerLine.reduce((s, x) => s + x.discPaise, 0);
    if (maxCapPaise !== null && rawTotal > maxCapPaise) {
      allocMap = allocatePaiseProportionally(
        rawPerLine.map((x) => ({ idx: x.idx, paise: x.linePaise })),
        maxCapPaise
      );
    } else {
      allocMap = new Map(rawPerLine.map((x) => [x.idx, x.discPaise]));
    }
  } else {
    let targetPaise = Math.min(
      eligibleSubtotalPaise,
      Math.max(0, Math.round(coupon.discountValue * 100))
    );
    if (maxCapPaise !== null) {
      targetPaise = Math.min(targetPaise, maxCapPaise);
    }
    allocMap = allocatePaiseProportionally(
      eligibleIndices.map((idx) => ({
        idx,
        paise: Math.max(0, Math.round(items[idx].lineTotal * 100)),
      })),
      targetPaise
    );
  }

  let totalDiscPaise = 0;
  const lineAllocations: CouponLineAllocation[] = items.map((it, idx) => {
    const linePaise = Math.max(0, Math.round(it.lineTotal * 100));
    const discPaise = allocMap.get(idx) || 0;
    totalDiscPaise += discPaise;
    return {
      productId: it.productId,
      cartItemId: it.cartItemId,
      eligible: eligibleFlags[idx],
      lineTotal: round2(linePaise / 100),
      discountAmount: round2(discPaise / 100),
      discountedLineTotal: round2(Math.max(0, linePaise - discPaise) / 100),
    };
  });

  return {
    valid: true,
    discountAmount: round2(totalDiscPaise / 100),
    eligibleSubtotal,
    eligibleProductIds: eligibleIndices.map((idx) => items[idx].productId),
    lineAllocations,
    message: "Coupon applied successfully",
  };
}
