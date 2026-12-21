import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  fail,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { checkoutOrder } from "@/lib/orders";
import { checkRateLimitDistributed } from "@/lib/rate-limit";

const checkoutSchema = z.object({
  addressId: z.coerce.number().int().positive().optional().nullable(),
  deliveryAddress: z
    .object({
      recipientName: z.string().min(1).max(150),
      phone: z.string().min(6).max(20),
      addressLine1: z.string().min(1).max(255),
      addressLine2: z.string().max(255).optional().nullable(),
      landmark: z.string().max(150).optional().nullable(),
      city: z.string().min(1).max(100),
      state: z.string().min(1).max(100),
      postalCode: z.string().min(3).max(20),
      latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
      longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
    })
    .optional()
    .nullable(),
  paymentMethod: z.enum(["COD", "UPI", "RAZORPAY", "ONLINE"]),
  deliverySlot: z.string().max(100).optional().nullable(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  couponCode: z.string().max(50).optional().nullable(),
  sessionToken: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const rl = await checkRateLimitDistributed(request, "checkout", 15, 60_000);
  if (!rl.allowed) {
    return fail("Too many checkout attempts. Please wait before trying again.", 429);
  }
  try {
    const preAuth = await resolveCartContext(request);
    if (!preAuth.user || preAuth.customerId === null) {
      return unauthorized("Authentication required to complete checkout");
    }

    const body = await request.json().catch(() => null);
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        "Invalid checkout request",
        parsed.error.flatten().fieldErrors
      );
    }

    const ctx = parsed.data.sessionToken
      ? await resolveCartContext(request, parsed.data.sessionToken)
      : preAuth;
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required to complete checkout");
    }

    const order = await checkoutOrder(ctx.customerId, ctx.user, {
      ...parsed.data,
      sessionToken: ctx.sessionToken,
    });

    return created(order, "Order placed successfully");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "EMPTY_CART") {
      return badRequest("Cannot proceed to checkout with an empty shopping cart");
    }
    if (msg === "ADDRESS_REQUIRED" || msg === "ADDRESS_NOT_FOUND") {
      return badRequest("Valid delivery address is required");
    }
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return badRequest(`Insufficient stock for ${msg.split(":")[1]}`);
    }
    if (msg.startsWith("VARIANT_UNAVAILABLE:")) {
      return badRequest(`Selected variant for ${msg.split(":")[1]} is no longer available`);
    }
    if (msg.startsWith("DELIVERY_INELIGIBLE:")) {
      return badRequest(msg.slice("DELIVERY_INELIGIBLE:".length));
    }
    if (msg.startsWith("DELIVERY_SLOT_UNAVAILABLE:")) {
      return badRequest(msg.slice("DELIVERY_SLOT_UNAVAILABLE:".length));
    }
    if (msg.startsWith("COUPON_INVALID:")) {
      return badRequest(msg.slice("COUPON_INVALID:".length));
    }
    if (msg.startsWith("WELCOME_ALREADY_REDEEMED:")) {
      return badRequest(msg.slice("WELCOME_ALREADY_REDEEMED:".length));
    }
    console.error("Checkout error:", err);
    return serverError("Checkout failed");
  }
}
