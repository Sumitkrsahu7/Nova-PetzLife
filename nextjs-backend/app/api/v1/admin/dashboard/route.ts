import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const [ordersRow, revenueRow, productsRow, customersRow] = await Promise.all([
      queryOne<RowDataPacket & { cnt: number }>("SELECT COUNT(*) AS cnt FROM orders"),
      queryOne<RowDataPacket & { total: string | number }>(
        "SELECT COALESCE(SUM(final_payable_amount), 0) AS total FROM orders WHERE order_status != 'CANCELLED'"
      ),
      queryOne<RowDataPacket & { cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND COALESCE(is_archived, 0) = 0"
      ),
      queryOne<RowDataPacket & { cnt: number }>("SELECT COUNT(*) AS cnt FROM customers"),
    ]);

    return ok(
      {
        totalOrders: Number(ordersRow?.cnt || 0),
        totalRevenue: Number(revenueRow?.total || 0),
        activeProducts: Number(productsRow?.cnt || 0),
        totalCustomers: Number(customersRow?.cnt || 0),
      },
      "Admin dashboard metrics fetched"
    );
  } catch (err) {
    console.error("Admin dashboard error:", err);
    return serverError("Failed to fetch admin dashboard");
  }
}
