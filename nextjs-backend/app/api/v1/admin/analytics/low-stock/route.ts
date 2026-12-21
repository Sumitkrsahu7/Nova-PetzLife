import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS", "INVENTORY_VIEW"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT p.id AS product_id, p.name AS product_name, p.sku,
              i.variant_id, pv.variant_name, pv.sku AS variant_sku,
              COALESCE(c.name, 'Uncategorized') AS category_name,
              i.available_stock AS current_stock, i.min_stock_threshold
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       LEFT JOIN product_variants pv ON pv.id = i.variant_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
         AND i.available_stock <= i.min_stock_threshold
       ORDER BY i.available_stock ASC, p.id ASC
       LIMIT 50`
    );

    return ok(
      rows.map((r) => {
        const curr = Number(r.current_stock || 0);
        const thresh = Number(r.min_stock_threshold || 5);
        return {
          productId: Number(r.product_id),
          variantId: r.variant_id !== null && r.variant_id !== undefined ? Number(r.variant_id) : null,
          variantName: r.variant_name || null,
          productName: r.variant_name ? `${r.product_name} (${r.variant_name})` : r.product_name,
          sku: r.variant_sku || r.sku,
          categoryName: r.category_name,
          currentStock: curr,
          lowStockThreshold: thresh,
          suggestedReorder: Math.max(10, thresh * 3 - curr),
        };
      }),
      "Low stock alerts fetched"
    );
  } catch (err) {
    console.error("Admin low stock error:", err);
    return serverError("Failed to fetch low stock alerts");
  }
}
