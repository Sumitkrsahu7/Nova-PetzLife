import crypto from "crypto";
import { NextRequest } from "next/server";
import { AuthUser, getAuthUser } from "./auth";
import { execute, pool, query, queryOne } from "./db";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

export interface CartContext {
  user: AuthUser | null;
  customerId: number | null;
  sessionToken: string | null;
}

export async function resolveCartContext(
  request: NextRequest,
  bodySessionToken?: string | null
): Promise<CartContext> {
  const user = await getAuthUser(request);
  const headerToken = request.headers.get("x-session-token")?.trim() || null;
  const queryToken =
    request.nextUrl.searchParams.get("sessionToken")?.trim() || null;
  const sessionToken =
    headerToken || queryToken || bodySessionToken?.trim() || null;

  let customerId: number | null = null;
  if (user) {
    const cust = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM customers WHERE user_id = ? LIMIT 1",
      [user.id]
    );
    if (cust) {
      customerId = Number(cust.id);
    } else {
      const res = await execute(
        `INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())`,
        [user.id, user.email, user.phone, user.firstName, user.lastName]
      );
      customerId = res.insertId;
    }
  }

  return { user, customerId, sessionToken };
}

interface CartRow extends RowDataPacket {
  id: number;
  customer_id: number | null;
  session_token: string | null;
  is_active: number;
}

export async function getOrCreateActiveCart(
  customerId: number | null,
  sessionToken: string | null
): Promise<CartRow> {
  if (customerId !== null) {
    const existing = await queryOne<CartRow>(
      "SELECT * FROM carts WHERE customer_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1",
      [customerId]
    );
    if (existing) return existing;

    // If guest sessionToken also has an active cart with items, bind it if customer has no cart yet
    if (sessionToken) {
      const guestCart = await queryOne<CartRow>(
        "SELECT * FROM carts WHERE session_token = ? AND customer_id IS NULL AND is_active = 1 ORDER BY id DESC LIMIT 1",
        [sessionToken]
      );
      if (guestCart) {
        await execute(
          "UPDATE carts SET customer_id = ?, updated_at = NOW() WHERE id = ?",
          [customerId, guestCart.id]
        );
        return { ...guestCart, customer_id: customerId };
      }
    }

    const token = sessionToken || crypto.randomUUID();
    const res = await execute(
      "INSERT INTO carts (customer_id, session_token, is_active, created_at, updated_at) VALUES (?, ?, 1, NOW(), NOW())",
      [customerId, token]
    );
    return {
      id: res.insertId,
      customer_id: customerId,
      session_token: token,
      is_active: 1,
    } as CartRow;
  }

  if (sessionToken) {
    const existing = await queryOne<CartRow>(
      "SELECT * FROM carts WHERE session_token = ? AND customer_id IS NULL AND is_active = 1 ORDER BY id DESC LIMIT 1",
      [sessionToken]
    );
    if (existing) return existing;
  }

  const newToken = sessionToken || crypto.randomUUID();
  const res = await execute(
    "INSERT INTO carts (customer_id, session_token, is_active, created_at, updated_at) VALUES (NULL, ?, 1, NOW(), NOW())",
    [newToken]
  );
  return {
    id: res.insertId,
    customer_id: null,
    session_token: newToken,
    is_active: 1,
  } as CartRow;
}

interface CartItemJoinedRow extends RowDataPacket {
  id: number;
  cart_id: number;
  product_id: number;
  variant_id: number | null;
  quantity: number;
  unit_price: string | number;
  product_name: string;
  product_slug: string;
  product_sku: string;
  category_slug: string | null;
  base_price: string | number;
  discounted_price: string | number | null;
  variant_name: string | null;
  variant_price: string | number | null;
  variant_discounted_price: string | number | null;
  primary_image_url: string | null;
  available_stock: number;
}

export async function getCartDto(cart: CartRow) {
  const rows = await query<CartItemJoinedRow[]>(
    `SELECT ci.id, ci.cart_id, ci.product_id, ci.variant_id, ci.quantity, ci.unit_price,
            p.name AS product_name, p.slug AS product_slug, p.sku AS product_sku,
            b.name AS brand_name,
            c.slug AS category_slug, p.base_price, p.discounted_price,
            pv.variant_name, pv.price AS variant_price, pv.discounted_price AS variant_discounted_price,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.id ASC LIMIT 1) AS primary_image_url,
            COALESCE(
              CASE WHEN ci.variant_id IS NOT NULL
                   THEN (SELECT i.available_stock FROM inventory i WHERE i.variant_id = ci.variant_id LIMIT 1)
                   ELSE (SELECT SUM(i.available_stock) FROM inventory i WHERE i.product_id = p.id)
              END,
              0
            ) AS available_stock
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN product_variants pv ON pv.id = ci.variant_id
     WHERE ci.cart_id = ?
     ORDER BY ci.id ASC`,
    [cart.id]
  );

  let subtotal = 0;
  let totalItems = 0;

  const items = rows.map((r) => {
    const effectivePrice =
      r.variant_id !== null
        ? Number(r.variant_discounted_price ?? r.variant_price ?? r.unit_price)
        : Number(r.discounted_price ?? r.base_price ?? r.unit_price);
    const qty = Number(r.quantity);
    const lineTotal = Math.round((effectivePrice * qty + Number.EPSILON) * 100) / 100;
    subtotal += lineTotal;
    totalItems += qty;

    return {
      id: Number(r.id),
      productId: Number(r.product_id),
      variantId: r.variant_id !== null ? Number(r.variant_id) : null,
      productName: r.product_name,
      productSlug: r.product_slug,
      brandName: (r.brand_name as string) || "Novapetz",
      sku: r.product_sku,
      categorySlug: r.category_slug,
      variantName: r.variant_name,
      imageUrl: r.primary_image_url,
      primaryImageUrl: r.primary_image_url,
      quantity: qty,
      unitPrice: effectivePrice,
      lineTotal,
      totalPrice: lineTotal,
      returnAllowed: true,
      returnWindowDays: 7,
      availableStock: Number(r.available_stock || 0),
      inStock: Number(r.available_stock || 0) >= qty,
    };
  });

  subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;

  return {
    id: Number(cart.id),
    customerId: cart.customer_id !== null ? Number(cart.customer_id) : null,
    sessionToken: cart.session_token,
    items,
    totalItems,
    subtotal,
  };
}

export async function addCartItem(
  cart: CartRow,
  productId: number,
  variantId: number | null,
  quantity: number
) {
  // Always compute unit price and stock from DB (never trust client price)
  const product = await queryOne<
    RowDataPacket & {
      id: number;
      base_price: string | number;
      discounted_price: string | number | null;
      is_active: number;
      is_archived: number | null;
    }
  >(
    "SELECT id, base_price, discounted_price, is_active, is_archived FROM products WHERE id = ? LIMIT 1",
    [productId]
  );

  if (!product || !product.is_active || product.is_archived) {
    throw new Error("PRODUCT_NOT_FOUND");
  }

  let unitPrice = Number(product.discounted_price ?? product.base_price);
  let availableStock = 0;

  if (variantId !== null) {
    const variant = await queryOne<
      RowDataPacket & {
        id: number;
        product_id: number;
        price: string | number;
        discounted_price: string | number | null;
        is_active: number;
      }
    >(
      "SELECT id, product_id, price, discounted_price, is_active FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1",
      [variantId, productId]
    );
    if (!variant || !variant.is_active) {
      throw new Error("VARIANT_NOT_FOUND");
    }
    unitPrice = Number(variant.discounted_price ?? variant.price);
    const inv = await queryOne<RowDataPacket & { available_stock: number }>(
      "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1",
      [variantId]
    );
    availableStock = Number(inv?.available_stock || 0);
  } else {
    const inv = await queryOne<RowDataPacket & { available_stock: number }>(
      "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ?",
      [productId]
    );
    availableStock = Number(inv?.available_stock || 0);
  }

  const existing = await queryOne<RowDataPacket & { id: number; quantity: number }>(
    variantId !== null
      ? "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id = ? LIMIT 1"
      : "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS NULL LIMIT 1",
    variantId !== null ? [cart.id, productId, variantId] : [cart.id, productId]
  );

  const newQty = (existing ? Number(existing.quantity) : 0) + quantity;
  if (availableStock > 0 && newQty > availableStock) {
    throw new Error(`INSUFFICIENT_STOCK:${availableStock}`);
  }
  if (availableStock <= 0) {
    throw new Error("OUT_OF_STOCK");
  }

  if (existing) {
    await execute(
      "UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = NOW() WHERE id = ?",
      [newQty, unitPrice, existing.id]
    );
  } else {
    await execute(
      `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, unit_price, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
      [cart.id, productId, variantId, quantity, unitPrice]
    );
  }

  return getCartDto(cart);
}

export async function mergeGuestCartIntoCustomer(
  customerId: number,
  guestSessionToken: string
) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [guestRows] = await conn.query<CartRow[]>(
      "SELECT * FROM carts WHERE session_token = ? AND customer_id IS NULL AND is_active = 1 LIMIT 1",
      [guestSessionToken]
    );
    const customerCart = await getOrCreateActiveCart(customerId, null);

    if (guestRows.length > 0 && Number(guestRows[0].id) !== Number(customerCart.id)) {
      const guestCartId = Number(guestRows[0].id);
      const [guestItems] = await conn.query<
        (RowDataPacket & {
          id: number;
          product_id: number;
          variant_id: number | null;
          quantity: number;
          unit_price: string | number;
        })[]
      >("SELECT id, product_id, variant_id, quantity, unit_price FROM cart_items WHERE cart_id = ?", [guestCartId]);

      for (const gi of guestItems) {
        const [invRows] = gi.variant_id !== null
          ? await conn.query<(RowDataPacket & { available_stock: number })[]>(
              "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE",
              [gi.variant_id]
            )
          : await conn.query<(RowDataPacket & { available_stock: number })[]>(
              "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ? FOR UPDATE",
              [gi.product_id]
            );
        const availableStock = Math.max(0, Number(invRows[0]?.available_stock || 0));
        if (availableStock <= 0) {
          continue;
        }

        const [existing] = await conn.query<(RowDataPacket & { id: number; quantity: number })[]>(
          gi.variant_id !== null
            ? "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE"
            : "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS NULL FOR UPDATE",
          gi.variant_id !== null
            ? [customerCart.id, gi.product_id, gi.variant_id]
            : [customerCart.id, gi.product_id]
        );
        if (existing.length > 0) {
          const clampedQty = Math.min(Number(existing[0].quantity) + Number(gi.quantity), availableStock);
          await conn.execute(
            "UPDATE cart_items SET quantity = ?, updated_at = NOW() WHERE id = ?",
            [clampedQty, existing[0].id]
          );
        } else {
          const clampedQty = Math.min(Number(gi.quantity), availableStock);
          if (clampedQty > 0) {
            await conn.execute(
              `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, unit_price, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
              [customerCart.id, gi.product_id, gi.variant_id, clampedQty, gi.unit_price]
            );
          }
        }
      }

      await conn.execute("DELETE FROM cart_items WHERE cart_id = ?", [guestCartId]);
      await conn.execute("UPDATE carts SET is_active = 0, updated_at = NOW() WHERE id = ?", [guestCartId]);
    }

    await conn.commit();
    return getCartDto(customerCart);
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}
