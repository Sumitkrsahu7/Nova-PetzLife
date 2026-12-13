import { NextRequest } from "next/server";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ productId: string }> }
) {
  try {
    const { productId } = await context.params;
    if (!/^\d+$/.test(productId)) return badRequest("Invalid product ID");
    const pid = Number(productId);

    const rows = await query<RowDataPacket[]>(
      `SELECT r.*, p.name AS product_name,
              CONCAT(COALESCE(c.first_name, 'Pet'), ' ', COALESCE(LEFT(c.last_name, 1), 'P'), '.') AS customer_name
       FROM reviews r
       LEFT JOIN products p ON p.id = r.product_id
       LEFT JOIN customers c ON c.id = r.customer_id
       WHERE r.product_id = ? AND r.status = 'APPROVED'
       ORDER BY r.created_at DESC, r.id DESC`,
      [pid]
    );

    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        productId: Number(r.product_id),
        productName: r.product_name || "Product",
        customerId: Number(r.customer_id),
        customerName: r.customer_name || "Pet Parent",
        rating: Number(r.rating),
        title: r.title || "",
        comment: r.comment || "",
        isVerifiedPurchase: Boolean(r.is_verified_purchase),
        status: r.status,
        adminReply: r.admin_reply,
        imageUrls: [],
        createdAt: r.created_at,
      })),
      "Product reviews fetched"
    );
  } catch (err) {
    console.error("Get reviews by product error:", err);
    return serverError("Failed to fetch product reviews");
  }
}
