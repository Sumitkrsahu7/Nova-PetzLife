import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { getOrCreateActiveCart, resolveCartContext } from "@/lib/cart";
import { execute } from "@/lib/db";

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);
    await execute("DELETE FROM cart_items WHERE cart_id = ?", [cart.id]);
    return ok(null, "Cart cleared");
  } catch (err) {
    console.error("Clear cart error:", err);
    return serverError("Failed to clear cart");
  }
}
