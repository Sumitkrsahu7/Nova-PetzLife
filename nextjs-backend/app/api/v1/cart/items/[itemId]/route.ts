import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound, ok, serverError } from "@/lib/api-response";
import {
  getCartDto,
  getOrCreateActiveCart,
  resolveCartContext,
} from "@/lib/cart";
import { execute, pool } from "@/lib/db";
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

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // Strict ownership check with row lock to serialize concurrent quantity updates
      const [itemRows] = await conn.query<
        (RowDataPacket & { id: number; product_id: number; variant_id: number | null })[]
      >(
        "SELECT id, product_id, variant_id FROM cart_items WHERE id = ? AND cart_id = ? LIMIT 1 FOR UPDATE",
        [id, cart.id]
      );
      const item = itemRows[0];
      if (!item) {
        await conn.rollback();
        return notFound("Cart item not found");
      }

      if (parsed.data.quantity === 0) {
        await conn.execute("DELETE FROM cart_items WHERE id = ? AND cart_id = ?", [
          id,
          cart.id,
        ]);
      } else {
        const [invRows] = item.variant_id
          ? await conn.query<(RowDataPacket & { available_stock: number })[]>(
              "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE",
              [item.variant_id]
            )
          : await conn.query<(RowDataPacket & { available_stock: number })[]>(
              "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ? FOR UPDATE",
              [item.product_id]
            );
        const stock = Number(invRows[0]?.available_stock || 0);
        if (stock <= 0) {
          await conn.rollback();
          return badRequest("This item is currently out of stock");
        }
        if (parsed.data.quantity > stock) {
          await conn.rollback();
          return badRequest(
            "Sorry, the requested quantity is currently unavailable. Please reduce the quantity or choose another option."
          );
        }

        await conn.execute(
          "UPDATE cart_items SET quantity = ?, updated_at = NOW() WHERE id = ? AND cart_id = ?",
          [parsed.data.quantity, id, cart.id]
        );
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback().catch(() => {});
      throw txErr;
    } finally {
      conn.release();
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
