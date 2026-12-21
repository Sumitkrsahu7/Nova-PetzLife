import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound, ok, serverError } from "@/lib/api-response";
import {
  addCartItem,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";

const addItemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  variantId: z.coerce.number().int().positive().optional().nullable(),
  quantity: z.coerce.number().int().min(1).max(100),
  sessionToken: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = addItemSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest(
        "Invalid cart item payload",
        parsed.error.flatten().fieldErrors
      );
    }

    const { productId, variantId, quantity, sessionToken } = parsed.data;
    const ctx = await resolveCartContext(request, sessionToken);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);
    const updated = await addCartItem(
      cart,
      productId,
      variantId ?? null,
      quantity
    );
    return ok(updated, "Item added to cart");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "PRODUCT_NOT_FOUND" || msg === "VARIANT_NOT_FOUND") {
      return notFound("Product or variant not found");
    }
    if (msg === "OUT_OF_STOCK") {
      return badRequest("Product is currently out of stock");
    }
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return badRequest(
        "Sorry, the requested quantity is currently unavailable. Please reduce the quantity or choose another option."
      );
    }
    console.error("Add cart item error:", err);
    return serverError("Failed to add item to cart");
  }
}
