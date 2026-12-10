import { NextRequest } from "next/server";
import { ok, parseSafeInt, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 10, 1, 50);

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      "SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?",
      [ctx.customerId]
    );
    const totalElements = Number(countRow?.total || 0);

    const rows = await query<RowDataPacket[]>(
      `SELECT id, order_number, order_status, payment_status, payment_method,
              total_amount, discount_amount, delivery_charge, cod_fee,
              final_payable_amount, delivery_slot, created_at
       FROM orders
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      [ctx.customerId, size, page * size]
    );

    const orderIds = rows.map((o) => Number(o.id));
    const itemsByOrder = new Map<number, Array<{
      productId: number;
      productName: string;
      variantLabel: string | null;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>>();

    if (orderIds.length > 0) {
      const placeholders = orderIds.map(() => "?").join(",");
      const itemRows = await query<RowDataPacket[]>(
        `SELECT oi.order_id, oi.product_id, oi.product_name, pv.variant_name,
                oi.quantity, oi.unit_price, oi.total_price, p.name AS joined_product_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN product_variants pv ON pv.id = oi.variant_id
         WHERE oi.order_id IN (${placeholders})
         ORDER BY oi.id ASC`,
        orderIds
      );
      for (const it of itemRows) {
        const oid = Number(it.order_id);
        const list = itemsByOrder.get(oid) || [];
        const qty = Number(it.quantity || 1);
        const unitPrice = Number(it.unit_price || 0);
        list.push({
          productId: Number(it.product_id),
          productName: it.product_name || it.joined_product_name || "Item",
          variantLabel: it.variant_name || null,
          quantity: qty,
          unitPrice,
          lineTotal: Number(it.total_price ?? unitPrice * qty),
        });
        itemsByOrder.set(oid, list);
      }
    }

    const content = rows.map((o) => ({
      id: Number(o.id),
      orderNumber: o.order_number,
      orderStatus: o.order_status,
      paymentStatus: o.payment_status,
      paymentMethod: o.payment_method,
      totalAmount: Number(o.total_amount),
      discountAmount: Number(o.discount_amount),
      deliveryCharge: Number(o.delivery_charge),
      codFee: Number(o.cod_fee || 0),
      finalPayableAmount: Number(o.final_payable_amount),
      deliverySlot: o.delivery_slot,
      createdAt: o.created_at,
      items: itemsByOrder.get(Number(o.id)) || [],
    }));

    return ok(
      {
        content,
        page,
        size,
        totalElements,
        totalPages: Math.ceil(totalElements / size),
      },
      "Customer orders fetched"
    );
  } catch (err) {
    console.error("Customer orders error:", err);
    return serverError("Failed to fetch customer orders");
  }
}
