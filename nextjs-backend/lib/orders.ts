import crypto from "crypto";
import { AuthUser } from "./auth";
import { pool, query, queryOne } from "./db";
import { parseAttributesJson } from "./variants";
import {
  DEFAULT_PREP_BUFFER_MINUTES,
  evaluateDeliveryEligibility,
  getStoreTimeContext,
  haversineDistanceKm,
  parseTimeToMinutes,
} from "./delivery";
import {
  calculateCodFee,
  calculateCouponDiscount,
  evaluateCouponForCart,
  PaymentPricingInput,
} from "./pricing";
import {
  calculateGstLineItem,
  GstRateConfig,
  isIntraStateSupply,
  resolveInvoiceDocumentType,
} from "./gst";
import {
  evaluateWelcomeCouponCode,
  recordWelcomeRedemptionTx,
} from "./welcome-offer";
import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";

export interface CheckoutPayload {
  addressId?: number | null;
  deliveryAddress?: {
    recipientName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string | null;
    landmark?: string | null;
    city: string;
    state: string;
    postalCode: string;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  paymentMethod: "COD" | "UPI" | "RAZORPAY" | "ONLINE";
  deliverySlot?: string | null;
  deliveryDate?: string | null;
  couponCode?: string | null;
  sessionToken?: string | null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function checkoutOrder(
  customerId: number,
  user: AuthUser,
  payload: CheckoutPayload
) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Resolve active cart (and merge guest cart if needed)
    let [cartRows] = await conn.query<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM carts WHERE customer_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [customerId]
    );

    if (cartRows.length === 0 && payload.sessionToken) {
      const [guestRows] = await conn.query<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM carts WHERE session_token = ? AND customer_id IS NULL AND is_active = 1 ORDER BY id DESC LIMIT 1 FOR UPDATE",
        [payload.sessionToken.trim()]
      );
      if (guestRows.length > 0) {
        await conn.execute(
          "UPDATE carts SET customer_id = ?, updated_at = NOW() WHERE id = ?",
          [customerId, guestRows[0].id]
        );
        cartRows = guestRows;
      }
    }

    if (cartRows.length === 0) {
      throw new Error("EMPTY_CART");
    }
    const cartId = Number(cartRows[0].id);

    const [cartItems] = await conn.query<
      (RowDataPacket & {
        id: number;
        product_id: number;
        variant_id: number | null;
        quantity: number;
        product_name: string;
        sku: string;
        brand_name: string | null;
        category_id: number | null;
        category_slug: string | null;
        base_price: string | number;
        discounted_price: string | number | null;
        variant_sku: string | null;
        variant_name: string | null;
        variant_attributes_json: string | null;
        variant_price: string | number | null;
        variant_mrp: string | number | null;
        variant_discounted_price: string | number | null;
        variant_is_active: number | null;
      })[]
    >(
      `SELECT ci.id, ci.product_id, ci.variant_id, ci.quantity,
              p.name AS product_name, p.sku, b.name AS brand_name,
              p.category_id, c.slug AS category_slug, p.base_price, p.discounted_price,
              pv.sku AS variant_sku, pv.variant_name, pv.attributes_json AS variant_attributes_json,
              pv.price AS variant_price, pv.mrp AS variant_mrp, pv.discounted_price AS variant_discounted_price,
              pv.is_active AS variant_is_active
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN product_variants pv ON pv.id = ci.variant_id
       WHERE ci.cart_id = ?`,
      [cartId]
    );

    if (cartItems.length === 0) {
      throw new Error("EMPTY_CART");
    }

    // 2. Lock inventory and reserve stock atomically
    let subtotal = 0;
    const preparedItems: Array<{
      productId: number;
      variantId: number | null;
      variantName: string | null;
      variantAttributesJson: string | null;
      productName: string;
      brandName: string | null;
      sku: string;
      categoryId: number | null;
      categorySlug: string | null;
      quantity: number;
      unitPrice: number;
      mrpSnapshot: number;
      lineTotal: number;
    }> = [];

    for (const ci of cartItems) {
      if (ci.variant_id !== null && !ci.variant_is_active) {
        throw new Error(`VARIANT_UNAVAILABLE:${ci.product_name}`);
      }
      const qty = Number(ci.quantity);
      const unitPrice =
        ci.variant_id !== null
          ? Number(ci.variant_discounted_price ?? ci.variant_price)
          : Number(ci.discounted_price ?? ci.base_price);
      const mrpSnapshot =
        ci.variant_id !== null
          ? Number(ci.variant_mrp ?? ci.variant_price ?? unitPrice)
          : Number(ci.base_price ?? unitPrice);
      const lineTotal = round2(unitPrice * qty);
      subtotal += lineTotal;

      // Atomic stock reservation
      if (ci.variant_id !== null) {
        const [invRows] = await conn.query<
          (RowDataPacket & { id: number; available_stock: number })[]
        >(
          "SELECT id, available_stock FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE",
          [ci.variant_id]
        );
        const avail = invRows.length > 0 ? Number(invRows[0].available_stock) : 0;
        if (avail < qty) {
          throw new Error(`INSUFFICIENT_STOCK:${ci.product_name}`);
        }
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock - ?, reserved_stock = reserved_stock + ?, updated_at = NOW() WHERE id = ?",
          [qty, qty, invRows[0].id]
        );
      } else {
        const [invRows] = await conn.query<
          (RowDataPacket & { id: number; available_stock: number })[]
        >(
          "SELECT id, available_stock FROM inventory WHERE product_id = ? ORDER BY available_stock DESC LIMIT 1 FOR UPDATE",
          [ci.product_id]
        );
        const avail = invRows.length > 0 ? Number(invRows[0].available_stock) : 0;
        if (avail < qty) {
          throw new Error(`INSUFFICIENT_STOCK:${ci.product_name}`);
        }
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock - ?, reserved_stock = reserved_stock + ?, updated_at = NOW() WHERE id = ?",
          [qty, qty, invRows[0].id]
        );
      }

      preparedItems.push({
        productId: Number(ci.product_id),
        variantId: ci.variant_id !== null ? Number(ci.variant_id) : null,
        variantName: ci.variant_name || null,
        variantAttributesJson: ci.variant_attributes_json || null,
        productName: ci.product_name,
        brandName: ci.brand_name || "Nova PetzLife",
        sku: ci.variant_sku || ci.sku || `SKU-${ci.product_id}`,
        categoryId: ci.category_id !== null && ci.category_id !== undefined ? Number(ci.category_id) : null,
        categorySlug: ci.category_slug,
        quantity: qty,
        unitPrice,
        mrpSnapshot,
        lineTotal,
      });
    }
    subtotal = round2(subtotal);

    // 3. Resolve & validate delivery address
    let addressSnapshot: Record<string, unknown> | null =
      payload.deliveryAddress || null;
    let custLat = payload.deliveryAddress?.latitude ?? null;
    let custLon = payload.deliveryAddress?.longitude ?? null;

    if (payload.addressId) {
      const [addrRows] = await conn.query<
        (RowDataPacket & {
          id: number;
          recipient_name: string;
          phone: string;
          address_line1: string;
          address_line2: string | null;
          landmark: string | null;
          city: string;
          state: string;
          postal_code: string;
          latitude: string | number | null;
          longitude: string | number | null;
        })[]
      >(
        "SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ? LIMIT 1",
        [payload.addressId, customerId]
      );
      if (addrRows.length === 0) {
        throw new Error("ADDRESS_NOT_FOUND");
      }
      const a = addrRows[0];
      addressSnapshot = {
        id: Number(a.id),
        recipientName: a.recipient_name,
        phone: a.phone,
        addressLine1: a.address_line1,
        addressLine2: a.address_line2,
        landmark: a.landmark,
        city: a.city,
        state: a.state,
        postalCode: a.postal_code,
        latitude: a.latitude !== null ? Number(a.latitude) : null,
        longitude: a.longitude !== null ? Number(a.longitude) : null,
      };
      custLat = a.latitude !== null ? Number(a.latitude) : null;
      custLon = a.longitude !== null ? Number(a.longitude) : null;
    }

    if (!addressSnapshot) {
      throw new Error("ADDRESS_REQUIRED");
    }

    // 4. Delivery radius & charge calculation
    const [shopRows] = await conn.query<
      (RowDataPacket & {
        latitude: string | number;
        longitude: string | number;
        delivery_radius_km: string | number;
      })[]
    >(
      "SELECT latitude, longitude, delivery_radius_km FROM shop_location ORDER BY id DESC LIMIT 1"
    );
    const [delivRows] = await conn.query<
      (RowDataPacket & {
        delivery_charge: string | number;
        free_delivery_threshold: string | number;
        min_order_value: string | number;
        prep_time_minutes: number;
        is_delivery_enabled: number;
      })[]
    >("SELECT * FROM delivery_settings ORDER BY id DESC LIMIT 1");

    const shopLat = shopRows.length > 0 ? Number(shopRows[0].latitude) : 8.5241;
    const shopLon =
      shopRows.length > 0 ? Number(shopRows[0].longitude) : 76.9366;
    const maxRadius =
      shopRows.length > 0 ? Number(shopRows[0].delivery_radius_km) : 20;

    const distanceKm =
      custLat !== null && custLon !== null
        ? haversineDistanceKm(shopLat, shopLon, custLat, custLon)
        : 0;

    const delivEval = evaluateDeliveryEligibility(
      distanceKm,
      maxRadius,
      subtotal,
      delivRows.length > 0
        ? {
            deliveryCharge: Number(delivRows[0].delivery_charge),
            freeDeliveryThreshold: Number(delivRows[0].free_delivery_threshold),
            minOrderValue: Number(delivRows[0].min_order_value),
            prepTimeMinutes: Number(delivRows[0].prep_time_minutes),
            isDeliveryEnabled: Boolean(delivRows[0].is_delivery_enabled),
          }
        : {
            deliveryCharge: 49,
            freeDeliveryThreshold: 500,
            minOrderValue: 0,
            prepTimeMinutes: 45,
            isDeliveryEnabled: true,
          }
    );

    if (!delivEval.eligible) {
      throw new Error(`DELIVERY_INELIGIBLE:${delivEval.message}`);
    }

    // 5. Coupon, Welcome discount, and COD fee (server-side, product-level)
    await conn.query("SELECT id FROM customers WHERE id = ? FOR UPDATE", [
      customerId,
    ]);
    const quantityDiscount = 0;
    let remaining = subtotal;
    const itemCouponDiscounts = new Array<number>(preparedItems.length).fill(0);

    // Coupon or Welcome discount (never stacked)
    let couponDiscount = 0;
    let welcomeDiscount = 0;
    let appliedCouponId: number | null = null;
    let appliedWelcomeCode: string | null = null;
    const couponCode = payload.couponCode?.trim().toUpperCase() || null;

    if (couponCode) {
      const welcomeEval = await evaluateWelcomeCouponCode({
        conn,
        code: couponCode,
        subtotal: remaining,
        customerId,
        userId: user.id,
        email: user.email,
      });

      if (welcomeEval.isWelcomeCode) {
        if (!welcomeEval.valid) {
          throw new Error(`COUPON_INVALID:${welcomeEval.message}`);
        }
        welcomeDiscount = welcomeEval.discountAmount;
        appliedWelcomeCode = welcomeEval.couponCode;
        remaining = round2(Math.max(0, remaining - welcomeDiscount));
      } else {
        const [cRows] = await conn.query<
          (RowDataPacket & {
            id: number;
            code: string;
            discount_type: string;
            discount_value: string | number;
            min_order_value: string | number | null;
            max_discount_amount: string | number | null;
            category_id: number | null;
            category_name: string | null;
            first_order_only: number | null;
            usage_limit: number | null;
            usage_count: number;
            per_customer_usage_limit: number | null;
            start_date: Date | null;
            end_date: Date | null;
            is_active: number;
          })[]
        >(
          `SELECT cp.*, c.name AS category_name
           FROM coupons cp
           LEFT JOIN categories c ON c.id = cp.category_id
           WHERE UPPER(cp.code) = ?
           LIMIT 1 FOR UPDATE`,
          [couponCode]
        );

        if (cRows.length === 0) {
          const [dRows] = await conn.query<
            (RowDataPacket & {
              id: number;
              coupon_code: string;
              discount_type: string;
              discount_value: string | number;
              min_purchase_amount: string | number | null;
              expires_at: Date | null;
              is_active: number;
            })[]
          >(
            `SELECT id, coupon_code, discount_type, discount_value, min_purchase_amount, expires_at, is_active
             FROM daily_offers
             WHERE UPPER(coupon_code) = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())
             ORDER BY updated_at DESC, id DESC
             LIMIT 1`,
            [couponCode]
          );
          if (dRows.length === 0) {
            throw new Error("COUPON_INVALID:Invalid coupon code");
          }
          const d = dRows[0];
          const dEval = calculateCouponDiscount(
            {
              id: Number(d.id),
              code: d.coupon_code,
              discountType: d.discount_type,
              discountValue: Number(d.discount_value),
              minOrderValue:
                d.min_purchase_amount !== null
                  ? Number(d.min_purchase_amount)
                  : null,
              maxDiscountAmount: null,
              usageLimit: null,
              usageCount: 0,
              perCustomerUsageLimit: null,
              startDate: null,
              endDate: d.expires_at,
              isActive: Boolean(d.is_active),
            },
            remaining,
            0
          );
          if (!dEval.valid) {
            throw new Error(`COUPON_INVALID:${dEval.message}`);
          }
          couponDiscount = dEval.discountAmount;
          remaining = round2(Math.max(0, remaining - couponDiscount));
        } else {

        const c = cRows[0];
        const [uRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
          "SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = ? AND customer_id = ?",
          [c.id, customerId]
        );
        const [ordCountRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
          "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND order_status <> 'CANCELLED'",
          [customerId]
        );

        const cEval = evaluateCouponForCart(
          {
            id: Number(c.id),
            code: c.code,
            discountType: c.discount_type,
            discountValue: Number(c.discount_value),
            minOrderValue:
              c.min_order_value !== null ? Number(c.min_order_value) : null,
            maxDiscountAmount:
              c.max_discount_amount !== null
                ? Number(c.max_discount_amount)
                : null,
            categoryId:
              c.category_id !== null && c.category_id !== undefined
                ? Number(c.category_id)
                : null,
            categoryName: c.category_name || null,
            firstOrderOnly: Boolean(c.first_order_only),
            usageLimit: c.usage_limit !== null ? Number(c.usage_limit) : null,
            usageCount: Number(c.usage_count || 0),
            perCustomerUsageLimit:
              c.per_customer_usage_limit !== null
                ? Number(c.per_customer_usage_limit)
                : null,
            startDate: c.start_date,
            endDate: c.end_date,
            isActive: Boolean(c.is_active),
          },
          preparedItems.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            categoryId: it.categoryId,
            categorySlug: it.categorySlug,
            quantity: it.quantity,
            lineTotal: it.lineTotal,
          })),
          {
            customerUsageCount: Number(uRows[0]?.cnt || 0),
            customerCompletedOrdersCount: Number(ordCountRows[0]?.cnt || 0),
          }
        );

        if (!cEval.valid) {
          throw new Error(`COUPON_INVALID:${cEval.message}`);
        }

        couponDiscount = cEval.discountAmount;
        appliedCouponId = Number(c.id);
        cEval.lineAllocations.forEach((alloc, idx) => {
          itemCouponDiscounts[idx] = alloc.discountAmount;
        });
        remaining = round2(Math.max(0, remaining - couponDiscount));
        }
      }
    }

    // Payment pricing (COD fee)
    const [pRows] = await conn.query<
      (RowDataPacket & {
        cod_charge_enabled: number;
        cod_charge_type: string;
        cod_fixed_fee: string | number;
        cod_percentage_fee: string | number;
        cod_min_fee: string | number | null;
        cod_max_fee: string | number | null;
        cod_free_above_amount: string | number | null;
        cod_label: string | null;
      })[]
    >("SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1");

    const pricingCfg: PaymentPricingInput =
      pRows.length > 0
        ? {
            codChargeEnabled: Boolean(pRows[0].cod_charge_enabled),
            codChargeType: pRows[0].cod_charge_type,
            codFixedFee: Number(pRows[0].cod_fixed_fee || 0),
            codPercentageFee: Number(pRows[0].cod_percentage_fee || 0),
            codMinFee:
              pRows[0].cod_min_fee !== null
                ? Number(pRows[0].cod_min_fee)
                : null,
            codMaxFee:
              pRows[0].cod_max_fee !== null
                ? Number(pRows[0].cod_max_fee)
                : null,
            codFreeAboveAmount:
              pRows[0].cod_free_above_amount !== null
                ? Number(pRows[0].cod_free_above_amount)
                : null,
            codLabel: pRows[0].cod_label || "Cash on Delivery Handling Fee",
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

    const isCod = payload.paymentMethod === "COD";
    const isUpi = payload.paymentMethod === "UPI";
    const upiDiscountPct =
      isUpi && pRows.length > 0 ? Number(pRows[0].upi_discount_percentage || 0) : 0;
    const upiDiscount =
      upiDiscountPct > 0 ? round2((remaining * upiDiscountPct) / 100) : 0;
    remaining = round2(Math.max(0, remaining - upiDiscount));

    const codFee = isCod ? calculateCodFee(remaining, pricingCfg) : 0;
    const totalDiscount = round2(
      quantityDiscount + couponDiscount + welcomeDiscount + upiDiscount
    );
    const deliveryCharge = delivEval.deliveryCharge;

    // 4a. Authoritative per-item GST & HSN calculation (supplier state: Kerala)
    const prodIdsForTax = Array.from(new Set(preparedItems.map((it) => it.productId)));
    const taxConfigMap = new Map<number, GstRateConfig>();
    if (prodIdsForTax.length > 0) {
      const tPh = prodIdsForTax.map(() => "?").join(",");
      const [taxRows] = await conn.query<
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
        prodIdsForTax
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

    const recipientState = String(addressSnapshot?.state || "Kerala");
    const intraState = isIntraStateSupply(recipientState, "Kerala");
    const placeOfSupply = intraState ? "Kerala (32)" : recipientState;
    const afterCouponSubtotal = round2(Math.max(0, subtotal - couponDiscount));
    const extraDiscountRatio =
      afterCouponSubtotal > 0
        ? Math.max(0, (afterCouponSubtotal - welcomeDiscount - upiDiscount) / afterCouponSubtotal)
        : 1;

    let totalTaxAmount = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let exclusiveTaxToAdd = 0;

    const itemTaxMap = new Map<
      number,
      ReturnType<typeof calculateGstLineItem>
    >();
    preparedItems.forEach((item, idx) => {
      const cfg = taxConfigMap.get(item.productId) || null;
      const afterItemCoupon = round2(Math.max(0, item.lineTotal - itemCouponDiscounts[idx]));
      const postDiscountLine = round2(afterItemCoupon * extraDiscountRatio);
      const gst = calculateGstLineItem({
        lineTotal: postDiscountLine,
        config: cfg,
        isIntraState: intraState,
      });
      itemTaxMap.set(idx, gst);
      totalTaxAmount = round2(totalTaxAmount + gst.taxAmount);
      totalCgst = round2(totalCgst + gst.cgstAmount);
      totalSgst = round2(totalSgst + gst.sgstAmount);
      totalIgst = round2(totalIgst + gst.igstAmount);
      if (cfg?.pricingMode === "EXCLUSIVE") {
        exclusiveTaxToAdd = round2(exclusiveTaxToAdd + gst.taxAmount);
      }
    });

    const finalPayableAmount = round2(
      remaining + exclusiveTaxToAdd + deliveryCharge + codFee
    );

    // 4b. Authoritative server-side delivery slot, 2-hour buffer & capacity check
    let resolvedDeliverySlot: string | null = payload.deliverySlot || null;
    if (payload.deliverySlot && payload.deliverySlot.trim()) {
      const baseSlotName = payload.deliverySlot.split(" [")[0].trim();
      const [slotRows] = await conn.query<
        (RowDataPacket & {
          id: number;
          slot_name: string;
          start_time: string;
          end_time: string;
          max_capacity: number;
        })[]
      >(
        "SELECT id, slot_name, start_time, end_time, max_capacity FROM delivery_slots WHERE slot_name = ? AND is_active = 1 LIMIT 1 FOR UPDATE",
        [baseSlotName]
      );
      if (slotRows.length > 0) {
        const slot = slotRows[0];
        const { todayDate, tomorrowDate, nowMinutes } = getStoreTimeContext();
        const prepBuffer = Number(
          delivEval.prepTimeMinutes || DEFAULT_PREP_BUFFER_MINUTES
        );
        const endMin = parseTimeToMinutes(slot.end_time);
        const canFulfillToday =
          nowMinutes < endMin && endMin >= nowMinutes + prepBuffer;
        const targetDate =
          payload.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.deliveryDate)
            ? payload.deliveryDate
            : canFulfillToday
              ? todayDate
              : tomorrowDate;

        if (targetDate < todayDate) {
          throw new Error(
            "DELIVERY_SLOT_UNAVAILABLE:Selected delivery date has already passed. Please choose today or a future date."
          );
        }
        if (targetDate === todayDate && !canFulfillToday) {
          throw new Error(
            `DELIVERY_SLOT_UNAVAILABLE:This order requires approximately ${Math.round((prepBuffer / 60) * 10) / 10} hours for preparation and delivery. Please select the next available delivery window.`
          );
        }

        const [capRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
          `SELECT COUNT(*) AS cnt
           FROM orders
           WHERE SUBSTRING_INDEX(delivery_slot, ' [', 1) = ?
             AND (delivery_slot LIKE ? OR (delivery_slot NOT LIKE '%[%' AND DATE_FORMAT(created_at, '%Y-%m-%d') = ?))
             AND order_status <> 'CANCELLED'
           FOR UPDATE`,
          [slot.slot_name, `%[${targetDate}]%`, targetDate]
        );
        if (Number(capRows[0]?.cnt || 0) >= Number(slot.max_capacity)) {
          throw new Error(
            "DELIVERY_SLOT_UNAVAILABLE:Selected delivery window is full. Please choose another available window."
          );
        }
        resolvedDeliverySlot = `${slot.slot_name} [${targetDate}]`;
      }
    }

    const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const ymd = nowIst.toISOString().slice(0, 10).replace(/-/g, "");
    const suffix = crypto.randomInt(1000, 9999);
    const orderNumber = `NPL-${ymd}-${suffix}`;
    const initialStatus = isCod ? "CONFIRMED" : "PENDING_PAYMENT";

    const [orderRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO orders (
        order_number, customer_id, order_status, total_amount, discount_amount,
        upi_discount_amount, delivery_charge, tax_amount, total_cgst, total_sgst, total_igst,
        place_of_supply, final_payable_amount, payment_status, payment_method,
        delivery_address_json, shop_distance_km, is_within_radius, delivery_slot,
        cod_fee, quantity_discount_amount, welcome_discount_amount, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, 1, ?, ?, ?, ?, NOW(), NOW())`,
      [
        orderNumber,
        customerId,
        initialStatus,
        subtotal,
        totalDiscount,
        upiDiscount,
        deliveryCharge,
        totalTaxAmount,
        totalCgst,
        totalSgst,
        totalIgst,
        placeOfSupply,
        finalPayableAmount,
        payload.paymentMethod,
        JSON.stringify(addressSnapshot),
        distanceKm,
        resolvedDeliverySlot,
        codFee,
        quantityDiscount,
        welcomeDiscount,
      ]
    );
    const orderId = orderRes.insertId;

    const prodIdsForPolicy = Array.from(new Set(preparedItems.map((it) => it.productId)));
    const policyMap = new Map<number, { returnAllowed: boolean; returnWindowDays: number; originalPackagingRequired: boolean; refundAllowed: boolean; refundMethod: string }>();
    if (prodIdsForPolicy.length > 0) {
      const ph = prodIdsForPolicy.map(() => "?").join(",");
      const [policyRows] = await conn.query<RowDataPacket[]>(
        `SELECT product_id, return_allowed, return_window_days, original_packaging_required, refund_allowed, refund_method
         FROM product_return_policies
         WHERE product_id IN (${ph})`,
        prodIdsForPolicy
      );
      for (const pr of policyRows) {
        policyMap.set(Number(pr.product_id), {
          returnAllowed: pr.return_allowed !== null && pr.return_allowed !== undefined ? Boolean(pr.return_allowed) : true,
          returnWindowDays: pr.return_window_days !== null && pr.return_window_days !== undefined ? Number(pr.return_window_days) : 7,
          originalPackagingRequired: pr.original_packaging_required !== null && pr.original_packaging_required !== undefined ? Boolean(pr.original_packaging_required) : true,
          refundAllowed: pr.refund_allowed !== null && pr.refund_allowed !== undefined ? Boolean(pr.refund_allowed) : true,
          refundMethod: pr.refund_method ? String(pr.refund_method) : "ORIGINAL_PAYMENT",
        });
      }
    }

    for (let idx = 0; idx < preparedItems.length; idx++) {
      const item = preparedItems[idx];
      const gst = itemTaxMap.get(idx);
      const pol = policyMap.get(item.productId) || {
        returnAllowed: true,
        returnWindowDays: 7,
        originalPackagingRequired: true,
        refundAllowed: true,
        refundMethod: "ORIGINAL_PAYMENT",
      };
      const itemReturnSnapshot = JSON.stringify({
        returnAllowed: pol.returnAllowed,
        returnWindowDays: pol.returnWindowDays,
        originalPackagingRequired: pol.originalPackagingRequired,
      });
      const itemRefundSnapshot = JSON.stringify({
        refundAllowed: pol.refundAllowed,
        refundMethod: pol.refundMethod,
      });

      await conn.execute(
        `INSERT INTO order_items (
          order_id, product_id, variant_id, variant_name, variant_attributes_json, product_name, brand_name, sku,
          hsn_code, quantity, unit_price, mrp_snapshot, total_price, taxable_amount,
          tax_rate, cgst_rate, sgst_rate, igst_rate, tax_amount,
          return_policy_snapshot, refund_policy_snapshot, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          orderId,
          item.productId,
          item.variantId,
          item.variantName,
          item.variantAttributesJson,
          item.productName,
          item.brandName,
          item.sku,
          gst?.hsnCode ?? null,
          item.quantity,
          item.unitPrice,
          item.mrpSnapshot,
          item.lineTotal,
          gst?.taxableAmount ?? item.lineTotal,
          gst?.taxRate ?? 0,
          gst?.cgstRate ?? 0,
          gst?.sgstRate ?? 0,
          gst?.igstRate ?? 0,
          gst?.taxAmount ?? 0,
          itemReturnSnapshot,
          itemRefundSnapshot,
        ]
      );
    }

    await conn.execute(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, reason, created_at)
       VALUES (?, NULL, ?, ?, 'Order placed via checkout', NOW())`,
      [orderId, initialStatus, user.email || user.phone || `user-${user.id}`]
    );

    if (appliedCouponId !== null && couponDiscount > 0) {
      await conn.execute(
        "UPDATE coupons SET usage_count = usage_count + 1 WHERE id = ?",
        [appliedCouponId]
      );
      await conn.execute(
        "INSERT INTO coupon_usage (coupon_id, customer_id, order_id, discount_applied, used_at) VALUES (?, ?, ?, ?, NOW())",
        [appliedCouponId, customerId, orderId, couponDiscount]
      );
    }

    // Only record welcome redemption immediately for confirmed COD orders;
    // online payment orders record redemption upon payment verification/capture.
    if (isCod && welcomeDiscount > 0) {
      await recordWelcomeRedemptionTx(conn, {
        customerId,
        userId: user.id,
        email: user.email,
        phone: user.phone || null,
        orderId,
        couponCode: appliedWelcomeCode || couponCode || "WELCOME",
        discountApplied: welcomeDiscount,
      });
    }

    // Clear cart
    await conn.execute("DELETE FROM cart_items WHERE cart_id = ?", [cartId]);
    await conn.execute(
      "UPDATE carts SET is_active = 0, updated_at = NOW() WHERE id = ?",
      [cartId]
    );

    await conn.commit();
    return getOrderDetailByNumber(orderNumber, customerId);
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

export async function getOrderDetailByNumber(
  orderNumber: string,
  customerId: number
) {
  const order = await queryOne<RowDataPacket & Record<string, unknown>>(
    "SELECT * FROM orders WHERE order_number = ? AND customer_id = ? LIMIT 1",
    [orderNumber, customerId]
  );
  if (!order) return null;

  const [items, history] = await Promise.all([
    query<RowDataPacket[]>(
      "SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC",
      [order.id]
    ),
    query<RowDataPacket[]>(
      "SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC, id ASC",
      [order.id]
    ),
  ]);

  return {
    id: Number(order.id),
    orderNumber: order.order_number,
    orderStatus: order.order_status,
    paymentStatus: order.payment_status,
    paymentMethod: order.payment_method,
    totalAmount: Number(order.total_amount),
    discountAmount: Number(order.discount_amount),
    quantityDiscountAmount: Number(order.quantity_discount_amount || 0),
    welcomeDiscountAmount: Number(order.welcome_discount_amount || 0),
    deliveryCharge: Number(order.delivery_charge),
    codFee: Number(order.cod_fee || 0),
    taxAmount: Number(order.tax_amount),
    finalPayableAmount: Number(order.final_payable_amount),
    deliveryAddress: order.delivery_address_json
      ? JSON.parse(String(order.delivery_address_json))
      : null,
    deliverySlot: order.delivery_slot,
    shopDistanceKm:
      order.shop_distance_km !== null ? Number(order.shop_distance_km) : null,
    createdAt: order.created_at,
    paidAt: order.paid_at,
    items: items.map((it) => ({
      id: Number(it.id),
      productId: Number(it.product_id),
      variantId: it.variant_id !== null ? Number(it.variant_id) : null,
      variantName: it.variant_name || null,
      variantAttributes: parseAttributesJson(
        it.variant_attributes_json ? String(it.variant_attributes_json) : null
      ),
      productName: it.product_name,
      brandName: it.brand_name,
      sku: it.sku,
      quantity: Number(it.quantity),
      unitPrice: Number(it.unit_price),
      mrpSnapshot:
        it.mrp_snapshot !== undefined && it.mrp_snapshot !== null
          ? Number(it.mrp_snapshot)
          : Number(it.unit_price),
      totalPrice: Number(it.total_price),
    })),
    statusHistory: history.map((h) => ({
      previousStatus: h.previous_status,
      newStatus: h.new_status,
      reason: h.reason,
      createdAt: h.created_at,
    })),
  };
}

export async function ensureInvoiceForOrder(
  conn: PoolConnection,
  orderId: number,
  customerName: string
) {
  const [existing] = await conn.query<(RowDataPacket & { id: number })[]>(
    "SELECT id FROM invoices WHERE order_id = ? LIMIT 1",
    [orderId]
  );
  if (existing.length > 0) return;

  const [oRows] = await conn.query<
    (RowDataPacket & {
      final_payable_amount: string | number;
      discount_amount: string | number;
      tax_amount: string | number;
      total_cgst: string | number;
      total_sgst: string | number;
      total_igst: string | number;
    })[]
  >(
    "SELECT final_payable_amount, discount_amount, tax_amount, total_cgst, total_sgst, total_igst FROM orders WHERE id = ?",
    [orderId]
  );
  if (oRows.length === 0) return;

  const total = Number(oRows[0].final_payable_amount);
  const taxTotal = Number(oRows[0].tax_amount || 0);
  const cgst = Number(oRows[0].total_cgst || 0);
  const sgst = Number(oRows[0].total_sgst || 0);
  const igst = Number(oRows[0].total_igst || 0);
  const taxable = round2(Math.max(0, total - taxTotal));
  const invNum = `INV-${new Date().getFullYear()}-${orderId}`;
  const docType = resolveInvoiceDocumentType(taxTotal, process.env.STORE_GSTIN);

  await conn.execute(
    `INSERT INTO invoices (
      order_id, invoice_number, invoice_date, customer_name,
      total_taxable_value, total_cgst, total_sgst, total_igst,
      total_amount, document_type, discount_amount, created_at
    ) VALUES (?, ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      orderId,
      invNum,
      customerName,
      taxable,
      cgst,
      sgst,
      igst,
      total,
      docType,
      Number(oRows[0].discount_amount || 0),
    ]
  );
}
