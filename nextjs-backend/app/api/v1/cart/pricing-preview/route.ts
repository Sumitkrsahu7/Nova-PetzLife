import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import {
  getCartDto,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
import {
  calculateGstLineItem,
  GstRateConfig,
  isIntraStateSupply,
  round2,
} from "@/lib/gst";
import {
  calculateCodFee,
  evaluateCouponForCart,
  PaymentPricingInput,
} from "@/lib/pricing";
import { evaluateWelcomeCouponCode } from "@/lib/welcome-offer";
import type { RowDataPacket } from "mysql2/promise";

interface PaymentPricingRow extends RowDataPacket {
  cod_charge_enabled: number;
  cod_charge_type: string;
  cod_fixed_fee: string | number;
  cod_percentage_fee: string | number;
  cod_min_fee: string | number | null;
  cod_max_fee: string | number | null;
  cod_free_above_amount: string | number | null;
  cod_label: string | null;
  upi_discount_percentage?: string | number | null;
}

interface WelcomeConfigRow extends RowDataPacket {
  is_enabled: number;
  offer_mode: string;
  discount_percentage: string | number;
  coupon_code: string | null;
  min_purchase_amount: string | number | null;
  max_discount_amount: string | number | null;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const couponCode = sp.get("couponCode")?.trim().toUpperCase() || null;
    const paymentMethod = (sp.get("paymentMethod") || "UPI").toUpperCase();
    const stateParam = sp.get("state")?.trim() || "Kerala";

    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);
    const cartDto = await getCartDto(cart);
    const subtotal = cartDto.subtotal;

    const [pricingRow] = await Promise.all([
      queryOne<PaymentPricingRow>(
        "SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
      ),
    ]);

    let couponDiscount = 0;
    let couponValid = false;
    let couponMessage = "";
    let eligibleSubtotal = 0;
    let appliedCouponCategoryName: string | null = null;
    const itemCouponDiscounts = new Array<number>(cartDto.items.length).fill(0);
    let lineAllocations: Array<{
      productId: number;
      cartItemId?: number;
      eligible: boolean;
      lineTotal: number;
      discountAmount: number;
      discountedLineTotal: number;
    }> = cartDto.items.map((it) => ({
      productId: it.productId,
      cartItemId: it.id,
      eligible: false,
      lineTotal: it.lineTotal,
      discountAmount: 0,
      discountedLineTotal: it.lineTotal,
    }));

    let welcomeDiscount = 0;
    if (couponCode) {
      const welcomeEval = await evaluateWelcomeCouponCode({
        code: couponCode,
        subtotal,
        customerId: ctx.customerId,
        userId: ctx.user?.id ?? null,
        email: ctx.user?.email ?? null,
      });

      if (welcomeEval.isWelcomeCode) {
        couponValid = welcomeEval.valid;
        couponMessage = welcomeEval.message;
        if (welcomeEval.valid) {
          welcomeDiscount = welcomeEval.discountAmount;
          eligibleSubtotal = subtotal;
        }
      } else {
        const coupon = await queryOne<RowDataPacket>(
          `SELECT cp.*, c.name AS category_name
           FROM coupons cp
           LEFT JOIN categories c ON c.id = cp.category_id
           WHERE UPPER(cp.code) = ? LIMIT 1`,
          [couponCode]
        );
        if (!coupon) {
          couponMessage = "Invalid coupon code";
        } else {
          appliedCouponCategoryName = (coupon.category_name as string) || null;
          let customerUsageCount = 0;
          let customerCompletedOrdersCount = 0;
          if (ctx.customerId !== null) {
            const [usageRow, orderRow] = await Promise.all([
              queryOne<RowDataPacket & { cnt: number }>(
                "SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = ? AND customer_id = ?",
                [coupon.id, ctx.customerId]
              ),
              queryOne<RowDataPacket & { cnt: number }>(
                "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND order_status <> 'CANCELLED'",
                [ctx.customerId]
              ),
            ]);
            customerUsageCount = Number(usageRow?.cnt || 0);
            customerCompletedOrdersCount = Number(orderRow?.cnt || 0);
          }

          const evalRes = evaluateCouponForCart(
            {
              id: Number(coupon.id),
              code: String(coupon.code),
              discountType: String(coupon.discount_type),
              discountValue: Number(coupon.discount_value),
              minOrderValue:
                coupon.min_order_value !== null
                  ? Number(coupon.min_order_value)
                  : null,
              maxDiscountAmount:
                coupon.max_discount_amount !== null
                  ? Number(coupon.max_discount_amount)
                  : null,
              categoryId:
                coupon.category_id !== null && coupon.category_id !== undefined
                  ? Number(coupon.category_id)
                  : null,
              categoryName: appliedCouponCategoryName,
              firstOrderOnly: Boolean(coupon.first_order_only),
              usageLimit:
                coupon.usage_limit !== null ? Number(coupon.usage_limit) : null,
              usageCount: Number(coupon.usage_count || 0),
              perCustomerUsageLimit:
                coupon.per_customer_usage_limit !== null
                  ? Number(coupon.per_customer_usage_limit)
                  : null,
              startDate: coupon.start_date,
              endDate: coupon.end_date,
              isActive: Boolean(coupon.is_active),
            },
            cartDto.items.map((it) => ({
              cartItemId: it.id,
              productId: it.productId,
              productName: it.productName,
              categoryId: it.categoryId,
              categorySlug: it.categorySlug,
              quantity: it.quantity,
              lineTotal: it.lineTotal,
            })),
            { customerUsageCount, customerCompletedOrdersCount }
          );

          couponValid = evalRes.valid;
          couponMessage = evalRes.message;
          eligibleSubtotal = evalRes.eligibleSubtotal;
          lineAllocations = evalRes.lineAllocations;
          if (evalRes.valid) {
            couponDiscount = evalRes.discountAmount;
            evalRes.lineAllocations.forEach((a, idx) => {
              itemCouponDiscounts[idx] = a.discountAmount;
            });
          }
        }
      }
    }

    const afterCoupon = round2(Math.max(0, subtotal - couponDiscount));

    const afterWelcome = round2(Math.max(0, afterCoupon - welcomeDiscount));
    const isUpi = paymentMethod === "UPI";
    const upiDiscountPct =
      isUpi && pricingRow ? Number(pricingRow.upi_discount_percentage || 0) : 0;
    const upiDiscount =
      upiDiscountPct > 0 ? round2((afterWelcome * upiDiscountPct) / 100) : 0;
    const discountedProductValue = round2(Math.max(0, afterWelcome - upiDiscount));

    // Product-level GST calculation after eligible coupon discounts
    const prodIds = Array.from(new Set(cartDto.items.map((it) => it.productId)));
    const taxConfigMap = new Map<number, GstRateConfig>();
    if (prodIds.length > 0) {
      const tPh = prodIds.map(() => "?").join(",");
      const taxRows = await query<
        (RowDataPacket & {
          product_id: number;
          hsn_code: string | null;
          cgst_rate: string | number;
          sgst_rate: string | number;
          igst_rate: string | number;
          is_tax_inclusive: number | null;
        })[]
      >(
        `SELECT ptc.product_id, tc.hsn_code, tc.cgst_rate, tc.sgst_rate, tc.igst_rate, ptc.is_tax_inclusive
         FROM product_tax_configurations ptc
         JOIN tax_configurations tc ON tc.id = ptc.tax_config_id
         WHERE ptc.product_id IN (${tPh}) AND tc.is_active = 1`,
        prodIds
      );
      for (const tr of taxRows) {
        taxConfigMap.set(Number(tr.product_id), {
          hsnCode: tr.hsn_code || null,
          cgstRate: Number(tr.cgst_rate || 0),
          sgstRate: Number(tr.sgst_rate || 0),
          igstRate: Number(tr.igst_rate || 0),
          pricingMode: tr.is_tax_inclusive === 0 ? "EXCLUSIVE" : "INCLUSIVE",
        });
      }
    }

    const intraState = isIntraStateSupply(stateParam, "Kerala");
    const extraRatio =
      afterCoupon > 0 ? discountedProductValue / afterCoupon : 1;

    let taxAmount = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let exclusiveTaxToAdd = 0;

    cartDto.items.forEach((it, idx) => {
      const cfg = taxConfigMap.get(it.productId) || null;
      const afterItemCoupon = round2(Math.max(0, it.lineTotal - itemCouponDiscounts[idx]));
      const postDiscountLine = round2(afterItemCoupon * extraRatio);
      const gst = calculateGstLineItem({
        lineTotal: postDiscountLine,
        config: cfg,
        isIntraState: intraState,
      });
      taxAmount = round2(taxAmount + gst.taxAmount);
      totalCgst = round2(totalCgst + gst.cgstAmount);
      totalSgst = round2(totalSgst + gst.sgstAmount);
      totalIgst = round2(totalIgst + gst.igstAmount);
      if (cfg?.pricingMode === "EXCLUSIVE") {
        exclusiveTaxToAdd = round2(exclusiveTaxToAdd + gst.taxAmount);
      }
    });

    const basePayable = round2(discountedProductValue + exclusiveTaxToAdd);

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
        couponDiscount,
        couponValid,
        couponMessage,
        couponCategoryName: appliedCouponCategoryName,
        eligibleSubtotal,
        lineAllocations,
        welcomeDiscount,
        upiDiscount,
        discountedProductValue,
        taxAmount,
        totalCgst,
        totalSgst,
        totalIgst,
        exclusiveTaxToAdd,
        basePayableBeforeCod: basePayable,
        codFee,
        codChargeEnabled: pricingConfig.codChargeEnabled,
        codLabel: pricingConfig.codLabel,
        upiPayable: basePayable,
        codPayable: round2(basePayable + codFee),
        selectedPaymentFee,
        selectedTotal: round2(basePayable + selectedPaymentFee),
      },
      "Pricing preview calculated"
    );
  } catch (err) {
    console.error("Cart pricing preview error:", err);
    return serverError("Failed to calculate pricing preview");
  }
}
