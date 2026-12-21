import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getOrderStatusLabel, resolvePaymentDisplay } from "@/lib/order-payment-display";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminPermission(request, ["ORDER_VIEW", "ORDER_EDIT", "MANAGE_ORDERS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  const trimmed = decodeURIComponent(id).trim();
  const isNumericId = /^\d+$/.test(trimmed);
  if (!isNumericId && !/^[A-Za-z0-9_-]{4,50}$/.test(trimmed)) {
    return badRequest("Invalid order ID or order number");
  }

  try {
    const o = await queryOne<RowDataPacket>(
      `SELECT o.*,
              COALESCE(c.first_name, u.first_name) AS cust_first_name,
              COALESCE(c.last_name, u.last_name) AS cust_last_name,
              u.email,
              COALESCE(c.phone, u.phone) AS cust_phone
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       WHERE ${isNumericId ? "o.id = ?" : "o.order_number = ?"} LIMIT 1`,
      [isNumericId ? Number(trimmed) : trimmed]
    );
    if (!o) return notFound("Order not found");

    const [items, history, latestPayment] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT oi.*, p.name AS joined_product_name, p.sku AS joined_sku,
                COALESCE(b.name, 'Novapetz') AS brand_name, pv.variant_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN product_variants pv ON pv.id = oi.variant_id
         WHERE oi.order_id = ?`,
        [o.id]
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at DESC, id DESC`,
        [o.id]
      ),
      queryOne<RowDataPacket>(
        `SELECT status, gateway_order_id, gateway_payment_id, failure_reason, method, completed_at
         FROM payments
         WHERE order_id = ?
         ORDER BY id DESC
         LIMIT 1`,
        [o.id]
      ),
    ]);

    const payDisplay = resolvePaymentDisplay({
      orderStatus: o.order_status,
      paymentMethod: o.payment_method,
      paymentStatus: o.payment_status,
      gatewayPaymentStatus: latestPayment?.status || null,
    });

    let parsedAddress = "";
    try {
      if (o.delivery_address_json) {
        const a = JSON.parse(String(o.delivery_address_json));
        parsedAddress = [
          a.addressLine1,
          a.addressLine2,
          a.city,
          a.state,
          a.postalCode,
        ]
          .filter(Boolean)
          .join(", ");
      }
    } catch {}

    return ok(
      {
        id: Number(o.id),
        orderNumber: o.order_number,
        orderStatus: o.order_status,
        orderStatusLabel: getOrderStatusLabel(o.order_status),
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        gatewayPaymentStatus: latestPayment?.status || null,
        gatewayOrderId: latestPayment?.gateway_order_id || null,
        gatewayPaymentId: latestPayment?.gateway_payment_id || null,
        paymentFailureReason: latestPayment?.failure_reason || null,
        paymentDisplayLabel: payDisplay.label,
        paymentDisplayShortLabel: payDisplay.shortLabel,
        paymentBadgeTone: payDisplay.tone,
        paymentExplanation: payDisplay.explanation || null,
        isRefundRequired: payDisplay.isRefundRequired,
        customerName:
          o.recipient_name ||
          `${o.cust_first_name || ""} ${o.cust_last_name || ""}`.trim() ||
          "Customer",
        customerEmail: o.email,
        customerPhone: o.recipient_phone || o.cust_phone || "",
        deliveryAddressJson: o.delivery_address_json || null,
        deliveryAddress:
          parsedAddress ||
          [o.address_line1, o.address_line2, o.city, o.state, o.postal_code]
            .filter(Boolean)
            .join(", "),
        deliverySlot: o.delivery_slot || null,
        totalAmount: Number(o.total_amount || 0),
        subtotalAmount: Number(o.subtotal_amount || 0),
        discountAmount: Number(o.discount_amount || 0),
        deliveryCharge: Number(o.delivery_charge || 0),
        codFee: Number(o.cod_fee || 0),
        finalPayableAmount: Number(o.final_payable_amount || 0),
        shopDistanceKm: o.shop_distance_km !== null ? Number(o.shop_distance_km) : null,
        createdAt: o.created_at,
        items: items.map((it) => {
          const calcTotal = Number(
            it.total_price ?? Number(it.unit_price) * Number(it.quantity)
          );
          return {
            id: Number(it.id),
            productId: Number(it.product_id),
            variantId: it.variant_id !== null && it.variant_id !== undefined ? Number(it.variant_id) : null,
            productName: it.product_name || it.joined_product_name || "Item",
            brandName: it.brand_name || "Novapetz",
            sku: it.sku || it.joined_sku || "",
            variantLabel: it.variant_name || null,
            variantAttributesJson: it.variant_attributes_json || null,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unit_price),
            mrpSnapshot:
              it.mrp_snapshot !== undefined && it.mrp_snapshot !== null
                ? Number(it.mrp_snapshot)
                : Number(it.unit_price),
            totalPrice: calcTotal,
            lineTotal: calcTotal,
            returnPolicySnapshot: it.return_policy_snapshot || "",
            refundPolicySnapshot: it.refund_policy_snapshot || "",
          };
        }),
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
