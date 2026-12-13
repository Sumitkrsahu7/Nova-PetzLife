import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import {
  getCartDto,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);
    const dto = await getCartDto(cart);
    return ok(dto, "Cart fetched");
  } catch (err) {
    console.error("Get cart error:", err);
    return serverError("Failed to fetch cart");
  }
}
