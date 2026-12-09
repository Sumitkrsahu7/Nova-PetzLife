import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import {
  getCartDto,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
import {
  calculateCodFee,
  evaluateQuantityDiscounts,
  PaymentPricingInput,
  QuantityDiscountRuleInput,
} from "@/lib/pricing";
import type { RowDataPacket } from "mysql2/promise";

interface QtyRuleRow extends RowDataPacket {
  id: number;
  name: string;
  min_quantity: number;
  discount_type: string;
  discount_value: string | number;
  min_order_value: string | number | null;
  max_discount_amount: string | number | null;
  eligible_product_ids: string | null;
  eligible_category_slugs: string | null;
  excluded_product_ids: string | null;
  excluded_category_slugs: string | null;
  is_stackable: number;
  is_active: number;
  priority: number;
  start_date: Date | null;
  end_date: Date | null;
}

interface PaymentPricingRow extends RowDataPacket {
  cod_charge_enabled: number;
  cod_charge_type: string;
  cod_fixed_fee: string | number;
  cod_percentage_fee: string | number;
  cod_min_fee: string | number | null;
  cod_max_fee: string | number | null;
  cod_free_above_amount: string | number | null;
  cod_label: string | null;
}

interface WelcomeConfigRow extends RowDataPacket {
  is_enabled: number;
  offer_mode: string;
  discount_percentage: string | number;
  coupon_code: string | null;
  min_purchase_amount: string | number | null;
  max_discount_amount: string | number | null;
  valid_from: Date | null;
  valid_until: Date | null;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const couponCode = sp.get("couponCode")?.trim() || null;
    const paymentMethod = (sp.get("paymentMethod") || "UPI").toUpperCase();

    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);
    const cartDto = await getCartDto(cart);
    const subtotal = cartDto.subtotal;

    const [ruleRows, pricingRow, welcomeRow] = await Promise.all([
      query<QtyRuleRow[]>(
        "SELECT * FROM quantity_discount_rules WHERE is_active = 1"
      ),
      queryOne<PaymentPricingRow>(
        "SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
      ),
      queryOne<WelcomeConfigRow>(
        "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
      ),
    ]);

    const rules: QuantityDiscountRuleInput[] = ruleRows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      minQuantity: Number(r.min_quantity),
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      minOrderValue:
        r.min_order_value !== null ? Number(r.min_order_value) : 0,
      maxDiscountAmount:
        r.max_discount_amount !== null ? Number(r.max_discount_amount) : null,
      eligibleProductIds: r.eligible_product_ids
        ? r.eligible_product_ids.split(",").map((s) => Number(s.trim())).filter(Boolean)
        : [],
      eligibleCategorySlugs: r.eligible_category_slugs
        ? r.eligible_category_slugs.split(",").map((s) => s.trim()).filter(Boolean)
        : [],
      excludedProductIds: r.excluded_product_ids
        ? r.excluded_product_ids.split(",").map((s) => Number(s.trim())).filter(Boolean)
        : [],
      excludedCategorySlugs: r.excluded_category_slugs
        ? r.excluded_category_slugs.split(",").map((s) => s.trim()).filter(Boolean)
        : [],
      isStackable: Boolean(r.is_stackable),
      isActive: Boolean(r.is_active),
      priority: Number(r.priority || 0),
      startDate: r.start_date,
      endDate: r.end_date,
    }));

    const qtyEval = evaluateQuantityDiscounts(
      cartDto.items.map((it) => ({
        productId: it.productId,
        categorySlug: it.categorySlug,
        quantity: it.quantity,
        lineTotal: it.lineTotal,
      })),
      subtotal,
      rules
    );

    const afterQty = Math.max(0, Math.round((subtotal - qtyEval.discountAmount) * 100) / 100);

    // Welcome discount eligibility (server-side verified)
    let welcomeDiscount = 0;
    if (ctx.customerId !== null && ctx.user && welcomeRow && welcomeRow.is_enabled && afterQty > 0) {
      const minPurchase = Number(welcomeRow.min_purchase_amount || 0);
      const codeMatches =
        welcomeRow.offer_mode !== "COUPON" ||
        (couponCode &&
          welcomeRow.coupon_code &&
          couponCode.toUpperCase() === welcomeRow.coupon_code.toUpperCase());

      if (afterQty >= minPurchase && codeMatches) {
        const redeemed = await queryOne<RowDataPacket & { cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM welcome_offer_redemptions
           WHERE customer_id = ? OR user_id = ? OR LOWER(normalized_email) = LOWER(?)`,
          [ctx.customerId, ctx.user.id, ctx.user.email]
        );
        if (Number(redeemed?.cnt || 0) === 0) {
          let wDisc = (afterQty * Number(welcomeRow.discount_percentage || 0)) / 100;
          if (welcomeRow.max_discount_amount) {
            wDisc = Math.min(wDisc, Number(welcomeRow.max_discount_amount));
          }
          welcomeDiscount = Math.round(Math.min(wDisc, afterQty) * 100) / 100;
        }
      }
    }

    const basePayable = Math.max(
      0,
      Math.round((afterQty - welcomeDiscount) * 100) / 100
    );

    const pricingConfig: PaymentPricingInput = pricingRow
      ? {
          codChargeEnabled: Boolean(pricingRow.cod_charge_enabled),
          codChargeType: pricingRow.cod_charge_type,
          codFixedFee: Number(pricingRow.cod_fixed_fee || 0),
          codPercentageFee: Number(pricingRow.cod_percentage_fee || 0),
          codMinFee:
            pricingRow.cod_min_fee !== null
              ? Number(pricingRow.cod_min_fee)
              : null,
          codMaxFee:
            pricingRow.cod_max_fee !== null
              ? Number(pricingRow.cod_max_fee)
              : null,
          codFreeAboveAmount:
            pricingRow.cod_free_above_amount !== null
              ? Number(pricingRow.cod_free_above_amount)
              : null,
          codLabel: pricingRow.cod_label || "Cash on Delivery Handling Fee",
        }
      : {
          codChargeEnabled: false,
          codChargeType: "FIXED",
          codFixedFee: 0,
          codPercentageFee: 0,
          codMinFee: null,
          codMaxFee: null,
          codFreeAboveAmount: null,
          codLabel: "Cash on Delivery Handling Fee",
        };

    const codFee = calculateCodFee(basePayable, pricingConfig);
    const selectedPaymentFee = paymentMethod === "COD" ? codFee : 0;

    return ok(
      {
        subtotal,
        quantityDiscount: qtyEval.discountAmount,
        appliedQuantityRules: qtyEval.appliedRuleNames,
        totalEligibleQuantity: qtyEval.totalEligibleQuantity,
        welcomeDiscount,
        basePayableBeforeCod: basePayable,
        codFee,
        codChargeEnabled: pricingConfig.codChargeEnabled,
        codLabel: pricingConfig.codLabel,
        upiPayable: basePayable,
        codPayable: Math.round((basePayable + codFee) * 100) / 100,
        selectedPaymentFee,
        selectedTotal:
          Math.round((basePayable + selectedPaymentFee) * 100) / 100,
      },
      "Pricing preview calculated"
    );
  } catch (err) {
    console.error("Cart pricing preview error:", err);
    return serverError("Failed to calculate pricing preview");
  }
}
