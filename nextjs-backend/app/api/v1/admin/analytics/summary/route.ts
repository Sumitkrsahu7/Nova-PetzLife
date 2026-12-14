import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { computeVerifiedGrossSales } from "@/lib/sales-report";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const [orderStats, salesSummary, couponRow, lowStockRow, statusRows, methodRows] =
      await Promise.all([
        queryOne<RowDataPacket>(
          `SELECT
             COUNT(*) AS total_orders,
             SUM(CASE WHEN payment_status = 'PAID' AND order_status <> 'CANCELLED' THEN 1 ELSE 0 END) AS paid_orders,
             SUM(CASE WHEN order_status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders,
             SUM(CASE WHEN order_status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_orders,
             SUM(CASE WHEN COALESCE(is_within_radius, 1) = 1 THEN 1 ELSE 0 END) AS within_20km
           FROM orders`
        ),
        computeVerifiedGrossSales(),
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
    const paidOrders = Number(orderStats?.paid_orders || 0);
    const totalRevenue = salesSummary.grossSales;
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
          paidOrders > 0 ? Math.round((totalRevenue / paidOrders) * 100) / 100 : 0,
        totalRefunded: salesSummary.totalRefunded,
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
