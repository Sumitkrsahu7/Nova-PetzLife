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
    const orderById = new Map<number, RowDataPacket>();
    for (const o of rows) {
      orderById.set(Number(o.id), o);
    }

    const itemsByOrder = new Map<number, Array<{
      orderItemId: number;
      productId: number;
      productName: string;
      variantLabel: string | null;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      returnAllowed: boolean;
      returnWindowDays: number;
      refundStatus: string | null;
      refundRequestedQty: number;
      remainingRefundableQty: number;
      isRefundEligible: boolean;
      refundIneligibleReason: string | null;
    }>>();

    if (orderIds.length > 0) {
      const placeholders = orderIds.map(() => "?").join(",");
      const [itemRows, retRows] = await Promise.all([
        query<RowDataPacket[]>(
          `SELECT oi.id, oi.order_id, oi.product_id, oi.product_name, oi.return_policy_snapshot,
                  pv.variant_name, oi.quantity, oi.unit_price, oi.total_price,
                  p.name AS joined_product_name,
                  rp.return_allowed, rp.return_window_days
           FROM order_items oi
           LEFT JOIN products p ON p.id = oi.product_id
           LEFT JOIN product_variants pv ON pv.id = oi.variant_id
           LEFT JOIN product_return_policies rp ON rp.product_id = oi.product_id
           WHERE oi.order_id IN (${placeholders})
           ORDER BY oi.id ASC`,
          orderIds
        ),
        query<RowDataPacket[]>(
          `SELECT rri.order_item_id, rri.quantity, rr.status
           FROM return_request_items rri
           INNER JOIN return_requests rr ON rr.id = rri.return_request_id
           WHERE rr.order_id IN (${placeholders})
           ORDER BY rr.id DESC`,
          orderIds
        ).catch(() => []),
      ]);

      const refundInfoByItem = new Map<number, { requestedQty: number; latestStatus: string | null }>();
      for (const rr of retRows) {
        const itemId = Number(rr.order_item_id);
        const cur = refundInfoByItem.get(itemId) || { requestedQty: 0, latestStatus: null };
        const st = String(rr.status || "").toUpperCase();
        if (!cur.latestStatus) cur.latestStatus = st;
        if (st !== "REJECTED" && st !== "CANCELLED") {
          cur.requestedQty += Number(rr.quantity || 0);
        }
        refundInfoByItem.set(itemId, cur);
      }

      const nowMs = Date.now();
      for (const it of itemRows) {
        const oid = Number(it.order_id);
        const o = orderById.get(oid);
        const orderStatus = String(o?.order_status || "").toUpperCase();
        const payStatus = String(o?.payment_status || "").toUpperCase();

        let returnAllowed = it.return_allowed !== null && it.return_allowed !== undefined ? Boolean(it.return_allowed) : true;
        let returnWindowDays = it.return_window_days !== null && it.return_window_days !== undefined ? Number(it.return_window_days) : 7;
        if (it.return_policy_snapshot) {
          try {
            const snap = JSON.parse(String(it.return_policy_snapshot));
            if (typeof snap.returnAllowed === "boolean") returnAllowed = snap.returnAllowed;
            if (typeof snap.returnWindowDays === "number") returnWindowDays = snap.returnWindowDays;
          } catch {}
        }

        const qty = Number(it.quantity || 1);
        const unitPrice = Number(it.unit_price || 0);
        const orderItemId = Number(it.id);
        const rInfo = refundInfoByItem.get(orderItemId) || { requestedQty: 0, latestStatus: null };
        const remainingRefundableQty = Math.max(0, qty - rInfo.requestedQty);

        const orderDateMs = o?.created_at ? new Date(String(o.created_at)).getTime() : nowMs;
        const withinWindow = nowMs <= orderDateMs + returnWindowDays * 24 * 60 * 60 * 1000;
        const orderDelivered = ["DELIVERED", "COMPLETED"].includes(orderStatus);
        const paymentOk = payStatus !== "FAILED";

        let isRefundEligible = false;
        let refundIneligibleReason: string | null = null;
        if (!returnAllowed) {
          refundIneligibleReason = "Not eligible for refund under this product's policy.";
        } else if (remainingRefundableQty <= 0) {
          refundIneligibleReason = "Refund already requested for this item.";
        } else if (!orderDelivered) {
          refundIneligibleReason = "Refunds can be requested after delivery.";
        } else if (!paymentOk) {
          refundIneligibleReason = "Failed payments are not eligible for refund.";
        } else if (!withinWindow) {
          refundIneligibleReason = `Refund window of ${returnWindowDays} days has expired.`;
        } else {
          isRefundEligible = true;
        }

        const list = itemsByOrder.get(oid) || [];
        list.push({
          orderItemId,
          productId: Number(it.product_id),
          productName: it.product_name || it.joined_product_name || "Item",
          variantLabel: it.variant_name || null,
          quantity: qty,
          unitPrice,
          lineTotal: Number(it.total_price ?? unitPrice * qty),
          returnAllowed,
          returnWindowDays,
          refundStatus: rInfo.latestStatus,
          refundRequestedQty: rInfo.requestedQty,
          remainingRefundableQty,
          isRefundEligible,
          refundIneligibleReason,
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
