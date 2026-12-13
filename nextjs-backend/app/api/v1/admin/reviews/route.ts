import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const status = request.nextUrl.searchParams.get("status")?.trim();
    const whereSql =
      status && status !== "ALL" ? "WHERE r.status = ?" : "";
    const params = status && status !== "ALL" ? [status] : [];

    const rows = await query<RowDataPacket[]>(
      `SELECT r.*, p.name AS product_name, c.first_name, c.last_name
       FROM reviews r
       LEFT JOIN products p ON p.id = r.product_id
       LEFT JOIN customers c ON c.id = r.customer_id
       ${whereSql}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 200`,
      params
    );

    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        productId: Number(r.product_id),
        productName: r.product_name || "Product",
        customerId: Number(r.customer_id),
        customerName:
          `${r.first_name || ""} ${r.last_name || ""}`.trim() || "Customer",
        rating: Number(r.rating),
        title: r.title || "",
        comment: r.comment || "",
        isVerifiedPurchase: Boolean(r.is_verified_purchase),
        status: r.status,
        adminReply: r.admin_reply,
        imageUrls: [],
        createdAt: r.created_at,
      })),
      "Admin reviews fetched"
    );
  } catch (err) {
    console.error("Admin reviews GET error:", err);
    return serverError("Failed to fetch reviews");
  }
}
