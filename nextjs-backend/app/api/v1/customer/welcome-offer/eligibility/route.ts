import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    const subtotal = Number(request.nextUrl.searchParams.get("subtotal") || 0);

    const cfg = await queryOne<RowDataPacket>(
      "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );

    if (!cfg || !Boolean(cfg.is_enabled)) {
      return ok(
        {
          eligible: false,
          discountAmount: 0,
          offerMode: cfg?.offer_mode || "DIRECT_PERCENTAGE",
          reason: "Welcome offer is currently disabled",
        },
        "Welcome offer eligibility checked"
      );
    }

    const now = Date.now();
    if (cfg.valid_from && new Date(cfg.valid_from).getTime() > now) {
      return ok({ eligible: false, discountAmount: 0, reason: "Offer not yet active" });
    }
    if (cfg.valid_until && new Date(cfg.valid_until).getTime() < now) {
      return ok({ eligible: false, discountAmount: 0, reason: "Offer expired" });
    }

    let isFirstOrder = true;
    if (ctx.customerId !== null) {
      const [ord, red] = await Promise.all([
        queryOne<RowDataPacket & { cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND order_status <> 'CANCELLED'",
          [ctx.customerId]
        ),
        queryOne<RowDataPacket & { cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM welcome_offer_redemptions WHERE customer_id = ?",
          [ctx.customerId]
        ),
      ]);
      if (Number(ord?.cnt || 0) > 0 || Number(red?.cnt || 0) > 0) {
        isFirstOrder = false;
      }
    }

    if (!isFirstOrder) {
      return ok(
        { eligible: false, discountAmount: 0, reason: "Only valid on first order" },
        "Welcome offer eligibility checked"
      );
    }

    const minPurchase = Number(cfg.min_purchase_amount || 0);
    if (subtotal > 0 && subtotal < minPurchase) {
      return ok(
        {
          eligible: false,
          discountAmount: 0,
          minPurchaseAmount: minPurchase,
          reason: `Minimum purchase of ₹${minPurchase} required`,
        },
        "Welcome offer eligibility checked"
      );
    }

    const pct = Number(cfg.discount_percentage || 0);
    const maxCap =
      cfg.max_discount_amount !== null ? Number(cfg.max_discount_amount) : Infinity;
    const rawDiscount = (Math.max(0, subtotal) * pct) / 100;
    const discountAmount = Number(Math.min(rawDiscount, maxCap).toFixed(2));

    return ok(
      {
        eligible: true,
        offerMode: cfg.offer_mode || "DIRECT_PERCENTAGE",
        discountPercentage: pct,
        couponCode: cfg.coupon_code || null,
        minPurchaseAmount: minPurchase,
        maxDiscountAmount: Number.isFinite(maxCap) ? maxCap : null,
        discountAmount,
        title: cfg.title || "Welcome Offer",
        description: cfg.description || "",
      },
      "Welcome offer eligibility checked"
    );
  } catch (err) {
    console.error("Welcome offer eligibility error:", err);
    return serverError("Failed to check welcome offer eligibility");
  }
}
