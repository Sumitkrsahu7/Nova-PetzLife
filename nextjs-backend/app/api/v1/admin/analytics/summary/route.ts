import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const [orderStats, refundRow, couponRow, lowStockRow, statusRows, methodRows] =
      await Promise.all([
        queryOne<RowDataPacket>(
          `SELECT
             COUNT(*) AS total_orders,
             COALESCE(SUM(CASE WHEN order_status != 'CANCELLED' THEN final_payable_amount ELSE 0 END), 0) AS total_revenue,
             SUM(CASE WHEN order_status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders,
             SUM(CASE WHEN order_status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_orders,
             SUM(CASE WHEN COALESCE(is_within_radius, 1) = 1 THEN 1 ELSE 0 END) AS within_20km
           FROM orders`
        ),
        queryOne<RowDataPacket>(
          "SELECT COALESCE(SUM(amount), 0) AS total_refunded FROM refunds WHERE status = 'PROCESSED'"
        ).catch(() => null),
        queryOne<RowDataPacket>(
          "SELECT COUNT(*) AS cnt FROM coupons WHERE is_active = 1"
        ),
        queryOne<RowDataPacket>(
          `SELECT COUNT(*) AS cnt
           FROM inventory i
           JOIN products p ON p.id = i.product_id
           WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
             AND i.available_stock <= i.min_stock_threshold`
        ),
        query<RowDataPacket[]>(
          "SELECT order_status, COUNT(*) AS cnt FROM orders GROUP BY order_status"
        ),
        query<RowDataPacket[]>(
          "SELECT payment_method, COUNT(*) AS cnt FROM orders GROUP BY payment_method"
        ),
      ]);

    const totalOrders = Number(orderStats?.total_orders || 0);
    const totalRevenue = Number(orderStats?.total_revenue || 0);
    const ordersByStatus: Record<string, number> = {};
    for (const r of statusRows) {
      if (r.order_status) ordersByStatus[String(r.order_status)] = Number(r.cnt || 0);
    }
    const paymentMethodBreakdown: Record<string, number> = {};
    for (const r of methodRows) {
      if (r.payment_method) paymentMethodBreakdown[String(r.payment_method)] = Number(r.cnt || 0);
    }

    return ok(
      {
        totalRevenue,
        totalOrders,
        deliveredOrders: Number(orderStats?.delivered_orders || 0),
        cancelledOrders: Number(orderStats?.cancelled_orders || 0),
        averageOrderValue:
          totalOrders > 0 ? Math.round((totalRevenue / totalOrders) * 100) / 100 : 0,
        totalRefunded: Number(refundRow?.total_refunded || 0),
        activeCouponsCount: Number(couponRow?.cnt || 0),
        lowStockCount: Number(lowStockRow?.cnt || 0),
        ordersWithin20kmCount: Number(orderStats?.within_20km || 0),
        ordersByStatus,
        paymentMethodBreakdown,
      },
      "Analytics summary fetched"
    );
  } catch (err) {
    console.error("Admin analytics summary error:", err);
    return serverError("Failed to fetch analytics summary");
  }
}
