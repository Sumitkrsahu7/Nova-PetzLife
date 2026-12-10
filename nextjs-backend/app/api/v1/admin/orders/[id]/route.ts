import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid order ID");

  try {
    const o = await queryOne<RowDataPacket>(
      `SELECT o.*, u.first_name, u.last_name, u.email, u.phone
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       WHERE o.id = ? LIMIT 1`,
      [Number(id)]
    );
    if (!o) return notFound("Order not found");

    const [items, history] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT oi.*, p.name AS joined_product_name, pv.variant_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN product_variants pv ON pv.id = oi.variant_id
         WHERE oi.order_id = ?`,
        [o.id]
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at DESC, id DESC`,
        [o.id]
      ),
    ]);

    return ok(
      {
        id: Number(o.id),
        orderNumber: o.order_number,
        orderStatus: o.order_status,
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        customerName:
          o.recipient_name ||
          `${o.first_name || ""} ${o.last_name || ""}`.trim() ||
          "Customer",
        customerEmail: o.email,
        customerPhone: o.recipient_phone || o.phone,
        deliveryAddress: [
          o.address_line1,
          o.address_line2,
          o.city,
          o.state,
          o.postal_code,
        ]
          .filter(Boolean)
          .join(", "),
        subtotalAmount: Number(o.subtotal_amount || 0),
        discountAmount: Number(o.discount_amount || 0),
        deliveryCharge: Number(o.delivery_charge || 0),
        codFee: Number(o.cod_fee || 0),
        finalPayableAmount: Number(o.final_payable_amount || 0),
        shopDistanceKm: o.shop_distance_km !== null ? Number(o.shop_distance_km) : null,
        createdAt: o.created_at,
        items: items.map((it) => ({
          id: Number(it.id),
          productId: Number(it.product_id),
          productName: it.product_name || it.joined_product_name || "Item",
          variantLabel: it.variant_name || null,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
          lineTotal: Number(it.total_price ?? Number(it.unit_price) * Number(it.quantity)),
        })),
        statusHistory: history.map((h) => ({
          status: h.status,
          note: h.notes,
          createdAt: h.created_at,
        })),
      },
      "Order details fetched"
    );
  } catch (err) {
    console.error("Admin order detail GET error:", err);
    return serverError("Failed to fetch order details");
  }
}
