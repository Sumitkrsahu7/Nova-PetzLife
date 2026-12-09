import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound, ok, serverError } from "@/lib/api-response";
import {
  getCartDto,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updateSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(100),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    if (!/^\d+$/.test(itemId)) {
      return badRequest("Invalid cart item ID");
    }
    const id = Number(itemId);

    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid quantity (0-100) is required");
    }

    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);

    // Strict ownership check: item must belong to the caller's active cart
    const item = await queryOne<
      RowDataPacket & { id: number; product_id: number; variant_id: number | null }
    >(
      "SELECT id, product_id, variant_id FROM cart_items WHERE id = ? AND cart_id = ? LIMIT 1",
      [id, cart.id]
    );
    if (!item) {
      return notFound("Cart item not found");
    }

    if (parsed.data.quantity === 0) {
      await execute("DELETE FROM cart_items WHERE id = ? AND cart_id = ?", [
        id,
        cart.id,
      ]);
    } else {
      const inv = item.variant_id
        ? await queryOne<RowDataPacket & { available_stock: number }>(
            "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1",
            [item.variant_id]
          )
        : await queryOne<RowDataPacket & { available_stock: number }>(
            "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ?",
            [item.product_id]
          );
      const stock = Number(inv?.available_stock || 0);
      if (stock <= 0 || parsed.data.quantity > stock) {
        return badRequest(`Only ${stock} units available in stock`);
      }

      await execute(
        "UPDATE cart_items SET quantity = ?, updated_at = NOW() WHERE id = ? AND cart_id = ?",
        [parsed.data.quantity, id, cart.id]
      );
    }

    const updated = await getCartDto(cart);
    return ok(updated, "Cart updated");
  } catch (err) {
    console.error("Update cart item error:", err);
    return serverError("Failed to update cart item");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    if (!/^\d+$/.test(itemId)) {
      return badRequest("Invalid cart item ID");
    }
    const id = Number(itemId);

    const ctx = await resolveCartContext(request);
    const cart = await getOrCreateActiveCart(ctx.customerId, ctx.sessionToken);

    const res = await execute(
      "DELETE FROM cart_items WHERE id = ? AND cart_id = ?",
      [id, cart.id]
    );
    if (res.affectedRows === 0) {
      return notFound("Cart item not found");
    }

    const updated = await getCartDto(cart);
    return ok(updated, "Item removed from cart");
  } catch (err) {
    console.error("Remove cart item error:", err);
    return serverError("Failed to remove cart item");
  }
}
