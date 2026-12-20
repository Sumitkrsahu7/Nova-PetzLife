import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { expandOrderStatusFilter } from "@/lib/order-status";
import { getOrderStatusLabel, resolvePaymentDisplay } from "@/lib/order-payment-display";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "ORDER_VIEW",
    "ORDER_EDIT",
    "MANAGE_ORDERS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 100);
    const status = sp.get("status")?.trim();
    const expandedStatuses = expandOrderStatusFilter(status);
    if (expandedStatuses !== null && expandedStatuses.length === 0) {
      return ok({ content: [], page, size, totalElements: 0 }, "Admin orders fetched");
    }

    const whereSql =
      expandedStatuses && expandedStatuses.length > 0
        ? `WHERE o.order_status IN (${expandedStatuses.map(() => "?").join(", ")})`
        : "";
    const params = expandedStatuses ? [...expandedStatuses] : [];

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total FROM orders o ${whereSql}`,
      params
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT o.id, o.order_number, o.order_status, o.payment_status, o.payment_method,
              o.final_payable_amount, o.cod_fee, o.delivery_slot, o.shop_distance_km, o.created_at,
              c.email AS customer_email, c.first_name, c.last_name, c.phone AS customer_phone,
              (SELECT p.status FROM payments p WHERE p.order_id = o.id ORDER BY p.id DESC LIMIT 1) AS gateway_payment_status,
              (SELECT p.gateway_payment_id FROM payments p WHERE p.order_id = o.id ORDER BY p.id DESC LIMIT 1) AS gateway_payment_id
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereSql}
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    return ok(
      {
        content: rows.map((r) => {
          const payDisplay = resolvePaymentDisplay({
            orderStatus: r.order_status,
            paymentMethod: r.payment_method,
            paymentStatus: r.payment_status,
            gatewayPaymentStatus: r.gateway_payment_status,
          });
          return {
            id: Number(r.id),
            orderNumber: r.order_number,
            orderStatus: r.order_status,
            orderStatusLabel: getOrderStatusLabel(r.order_status),
            paymentStatus: r.payment_status,
            paymentMethod: r.payment_method,
            gatewayPaymentStatus: r.gateway_payment_status || null,
            gatewayPaymentId: r.gateway_payment_id || null,
            paymentDisplayLabel: payDisplay.label,
            paymentDisplayShortLabel: payDisplay.shortLabel,
            paymentBadgeTone: payDisplay.tone,
            isRefundRequired: payDisplay.isRefundRequired,
            finalPayableAmount: Number(r.final_payable_amount),
            codFee: Number(r.cod_fee || 0),
            deliverySlot: r.delivery_slot || null,
            shopDistanceKm: r.shop_distance_km !== null && r.shop_distance_km !== undefined ? Number(r.shop_distance_km) : 0,
            customerEmail: r.customer_email,
            customerPhone: r.customer_phone || "",
            customerName: `${r.first_name || ""} ${r.last_name || ""}`.trim(),
            createdAt: r.created_at,
          };
        }),
        page,
        size,
        totalElements: Number(countRow?.total || 0),
      },
      "Admin orders fetched"
    );
  } catch (err) {
    console.error("Admin orders error:", err);
    return serverError("Failed to fetch admin orders");
  }
}
