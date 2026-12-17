import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { round2 } from "@/lib/gst";
import {
  getLatestWelcomeConfig,
  hasCustomerRedeemedWelcome,
  isWelcomeConfigActive,
} from "@/lib/welcome-offer";

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    const subtotal = Number(request.nextUrl.searchParams.get("subtotal") || 0);

    if (ctx.customerId === null || !ctx.user) {
      return ok(
        {
          eligible: false,
          discountAmount: 0,
          reason: "Authentication required for welcome offer",
        },
        "Welcome offer eligibility checked"
      );
    }

    const cfg = await getLatestWelcomeConfig();
    const activeCheck = isWelcomeConfigActive(cfg);
    if (!activeCheck.active || !cfg) {
      return ok(
        {
          eligible: false,
          discountAmount: 0,
          reason: activeCheck.reason,
        },
        "Welcome offer eligibility checked"
      );
    }

    const alreadyRedeemed = await hasCustomerRedeemedWelcome({
      customerId: ctx.customerId,
      userId: ctx.user.id,
      email: ctx.user.email,
    });

    if (alreadyRedeemed) {
      return ok(
        {
          eligible: false,
          alreadyRedeemed: true,
          discountAmount: 0,
          reason: "Welcome offer already redeemed on this account",
        },
        "Welcome offer eligibility checked"
      );
    }

    const discountAmount = round2((Math.max(0, subtotal) * cfg.discountPercentage) / 100);

    return ok(
      {
        eligible: true,
        offerMode: "COUPON",
        discountPercentage: cfg.discountPercentage,
        couponCode: cfg.couponCode,
        minPurchaseAmount: 0,
        maxDiscountAmount: null,
        discountAmount,
        title: cfg.title,
        description: cfg.description,
      },
      "Welcome offer eligibility checked"
    );
  } catch (err) {
    console.error("Welcome offer eligibility error:", err);
    return serverError("Failed to check welcome offer eligibility");
  }
}
