import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const limit = parseSafeInt(
      request.nextUrl.searchParams.get("limit"),
      10,
      1,
      50
    );

    const rows = await query<RowDataPacket[]>(
      `SELECT oi.product_id, oi.product_name,
              COALESCE(oi.brand_name, 'Novapetz') AS brand_name,
              SUM(oi.quantity) AS total_quantity_sold,
              SUM(oi.total_price) AS total_revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status != 'CANCELLED'
       GROUP BY oi.product_id, oi.product_name, oi.brand_name
       ORDER BY total_quantity_sold DESC, total_revenue DESC
       LIMIT ?`,
      [limit]
    );

    return ok(
      rows.map((r) => ({
        productId: Number(r.product_id),
        productName: r.product_name,
        brandName: r.brand_name,
        totalQuantitySold: Number(r.total_quantity_sold || 0),
        totalRevenue: Number(r.total_revenue || 0),
      })),
      "Top products fetched"
    );
  } catch (err) {
    console.error("Admin top products error:", err);
    return serverError("Failed to fetch top products");
  }
}
