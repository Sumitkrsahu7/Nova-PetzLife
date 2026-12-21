import crypto from "crypto";
import { NextRequest } from "next/server";
import { AuthUser, getAuthUser } from "./auth";
import { execute, pool, query, queryOne } from "./db";
import { parseAttributesJson } from "./variants";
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
  variant_sku: string | null;
  variant_attributes_json: string | null;
  variant_image_url: string | null;
  variant_price: string | number | null;
  variant_mrp: string | number | null;
  variant_discounted_price: string | number | null;
  primary_image_url: string | null;
  available_stock: number;
}

export async function getCartDto(cart: CartRow) {
  const rows = await query<CartItemJoinedRow[]>(
    `SELECT ci.id, ci.cart_id, ci.product_id, ci.variant_id, ci.quantity, ci.unit_price,
            p.name AS product_name, p.slug AS product_slug, p.sku AS product_sku,
            b.name AS brand_name,
            p.category_id AS category_id, c.name AS category_name, c.slug AS category_slug,
            p.base_price, p.discounted_price,
            pv.variant_name, pv.sku AS variant_sku, pv.attributes_json AS variant_attributes_json,
            pv.image_url AS variant_image_url, pv.price AS variant_price, pv.mrp AS variant_mrp, pv.discounted_price AS variant_discounted_price,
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

    const resolvedImage = r.variant_image_url || r.primary_image_url;
    const mrp =
      r.variant_id !== null
        ? Number(r.variant_mrp ?? r.variant_price ?? effectivePrice)
        : Number(r.base_price ?? effectivePrice);

    const avail = Number(r.available_stock || 0);
    return {
      id: Number(r.id),
      productId: Number(r.product_id),
      variantId: r.variant_id !== null ? Number(r.variant_id) : null,
      productName: r.product_name,
      productSlug: r.product_slug,
      brandName: (r.brand_name as string) || "Novapetz",
      sku: r.variant_sku || r.product_sku,
      categoryId: r.category_id !== null && r.category_id !== undefined ? Number(r.category_id) : null,
      categoryName: (r.category_name as string) || null,
      categorySlug: r.category_slug,
      variantName: r.variant_name,
      variantAttributes: parseAttributesJson(r.variant_attributes_json),
      imageUrl: resolvedImage,
      primaryImageUrl: resolvedImage,
      quantity: qty,
      unitPrice: effectivePrice,
      mrp,
      lineTotal,
      totalPrice: lineTotal,
      returnAllowed: true,
      returnWindowDays: 7,
      inStock: avail > 0,
      lowStock: avail > 0 && avail <= 5,
      canFulfillRequestedQty: avail >= qty,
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
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Always compute unit price and stock from DB inside a transaction (never trust client price)
    const [prodRows] = await conn.query<
      (RowDataPacket & {
        id: number;
        base_price: string | number;
        discounted_price: string | number | null;
        is_active: number;
        is_archived: number | null;
      })[]
    >(
      "SELECT id, base_price, discounted_price, is_active, is_archived FROM products WHERE id = ? LIMIT 1",
      [productId]
    );
    const product = prodRows[0];

    if (!product || !product.is_active || product.is_archived) {
      throw new Error("PRODUCT_NOT_FOUND");
    }

    let unitPrice = Number(product.discounted_price ?? product.base_price);
    let availableStock = 0;

    if (variantId !== null) {
      const [varRows] = await conn.query<
        (RowDataPacket & {
          id: number;
          product_id: number;
          price: string | number;
          discounted_price: string | number | null;
          is_active: number;
        })[]
      >(
        "SELECT id, product_id, price, discounted_price, is_active FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1",
        [variantId, productId]
      );
      const variant = varRows[0];
      if (!variant || !variant.is_active) {
        throw new Error("VARIANT_NOT_FOUND");
      }
      unitPrice = Number(variant.discounted_price ?? variant.price);
      const [invRows] = await conn.query<(RowDataPacket & { available_stock: number })[]>(
        "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE",
        [variantId]
      );
      availableStock = Number(invRows[0]?.available_stock || 0);
    } else {
      const [invRows] = await conn.query<(RowDataPacket & { available_stock: number })[]>(
        "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ? FOR UPDATE",
        [productId]
      );
      availableStock = Number(invRows[0]?.available_stock || 0);
    }

    if (availableStock <= 0) {
      throw new Error("OUT_OF_STOCK");
    }

    // Lock existing cart line row(s) to prevent duplicate lines or lost increments on rapid concurrent clicks
    const [existingRows] = await conn.query<(RowDataPacket & { id: number; quantity: number })[]>(
      variantId !== null
        ? "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id = ? ORDER BY id ASC FOR UPDATE"
        : "SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS NULL ORDER BY id ASC FOR UPDATE",
      variantId !== null ? [cart.id, productId, variantId] : [cart.id, productId]
    );

    const existing = existingRows[0];
    const currentQty = existingRows.reduce((sum, r) => sum + Number(r.quantity || 0), 0);
    const newQty = currentQty + quantity;
    if (newQty > availableStock) {
      throw new Error(`INSUFFICIENT_STOCK:${availableStock}`);
    }

    if (existing) {
      await conn.execute(
        "UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = NOW() WHERE id = ?",
        [newQty, unitPrice, existing.id]
      );
      if (existingRows.length > 1) {
        const extraIds = existingRows.slice(1).map((r) => r.id);
        await conn.execute(
          `DELETE FROM cart_items WHERE id IN (${extraIds.map(() => "?").join(",")})`,
          extraIds
        );
      }
    } else {
      await conn.execute(
        `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, unit_price, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
        [cart.id, productId, variantId, quantity, unitPrice]
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  return getCartDto(cart);
}

export interface MergeFallbackItem {
  productId: number;
  variantId?: number | null;
  quantity: number;
}

export async function mergeGuestCartIntoCustomer(
  customerId: number,
  guestSessionToken: string,
  fallbackItems: MergeFallbackItem[] = []
) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [guestRows] = await conn.query<CartRow[]>(
      "SELECT * FROM carts WHERE session_token = ? AND customer_id IS NULL AND is_active = 1 ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [guestSessionToken]
    );

    const [custCartRows] = await conn.query<CartRow[]>(
      "SELECT * FROM carts WHERE customer_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [customerId]
    );
    let customerCart: CartRow;
    if (custCartRows.length > 0) {
      customerCart = custCartRows[0];
    } else {
      const token = crypto.randomUUID();
      const [insRes] = await conn.execute<ResultSetHeader>(
        "INSERT INTO carts (customer_id, session_token, is_active, created_at, updated_at) VALUES (?, ?, 1, NOW(), NOW())",
        [customerId, token]
      );
      customerCart = {
        id: insRes.insertId,
        customer_id: customerId,
        session_token: token,
        is_active: 1,
      } as CartRow;
    }

    const itemsToMerge: Array<{
      product_id: number;
      variant_id: number | null;
      quantity: number;
    }> = [];

    let guestCartId: number | null = null;
    if (guestRows.length > 0 && Number(guestRows[0].id) !== Number(customerCart.id)) {
      guestCartId = Number(guestRows[0].id);
      const [guestItems] = await conn.query<
        (RowDataPacket & {
          id: number;
          product_id: number;
          variant_id: number | null;
          quantity: number;
        })[]
      >("SELECT id, product_id, variant_id, quantity FROM cart_items WHERE cart_id = ?", [guestCartId]);
      for (const gi of guestItems) {
        itemsToMerge.push({
          product_id: Number(gi.product_id),
          variant_id: gi.variant_id !== null ? Number(gi.variant_id) : null,
          quantity: Number(gi.quantity),
        });
      }
    }

    // Fallback: if DB guest cart had no items (e.g. offline/interrupted add before login), merge validated fallback items
    if (itemsToMerge.length === 0 && Array.isArray(fallbackItems) && fallbackItems.length > 0) {
      for (const fi of fallbackItems) {
        if (fi && Number(fi.productId) > 0 && Number(fi.quantity) > 0) {
          itemsToMerge.push({
            product_id: Number(fi.productId),
            variant_id: fi.variantId ? Number(fi.variantId) : null,
            quantity: Number(fi.quantity),
          });
        }
      }
    }

    for (const gi of itemsToMerge) {
      // Always re-validate product, price, and stock from DB (never trust client price/stock)
      const [prodRows] = await conn.query<
        (RowDataPacket & {
          id: number;
          base_price: string | number;
          discounted_price: string | number | null;
          is_active: number;
          is_archived: number | null;
        })[]
      >(
        "SELECT id, base_price, discounted_price, is_active, is_archived FROM products WHERE id = ? LIMIT 1",
        [gi.product_id]
      );
      if (prodRows.length === 0 || !prodRows[0].is_active || prodRows[0].is_archived) {
        continue;
      }

      let dbUnitPrice = Number(prodRows[0].discounted_price ?? prodRows[0].base_price);
      let availableStock = 0;

      if (gi.variant_id !== null) {
        const [varRows] = await conn.query<
          (RowDataPacket & {
            id: number;
            price: string | number;
            discounted_price: string | number | null;
            is_active: number;
          })[]
        >(
          "SELECT id, price, discounted_price, is_active FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1",
          [gi.variant_id, gi.product_id]
        );
        if (varRows.length === 0 || !varRows[0].is_active) {
          continue;
        }
        dbUnitPrice = Number(varRows[0].discounted_price ?? varRows[0].price);
        const [invRows] = await conn.query<(RowDataPacket & { available_stock: number })[]>(
          "SELECT COALESCE(available_stock, 0) AS available_stock FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE",
          [gi.variant_id]
        );
        availableStock = Math.max(0, Number(invRows[0]?.available_stock || 0));
      } else {
        const [invRows] = await conn.query<(RowDataPacket & { available_stock: number })[]>(
          "SELECT COALESCE(SUM(available_stock), 0) AS available_stock FROM inventory WHERE product_id = ? FOR UPDATE",
          [gi.product_id]
        );
        availableStock = Math.max(0, Number(invRows[0]?.available_stock || 0));
      }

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
          "UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = NOW() WHERE id = ?",
          [clampedQty, dbUnitPrice, existing[0].id]
        );
      } else {
        const clampedQty = Math.min(Number(gi.quantity), availableStock);
        if (clampedQty > 0) {
          await conn.execute(
            `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, unit_price, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
            [customerCart.id, gi.product_id, gi.variant_id, clampedQty, dbUnitPrice]
          );
        }
      }
    }

    if (guestCartId !== null) {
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
