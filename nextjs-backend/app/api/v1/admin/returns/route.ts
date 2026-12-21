import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["ORDER_VIEW", "ORDER_EDIT", "MANAGE_ORDERS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT rr.*, o.order_number, c.email AS customer_email, c.first_name, c.last_name
       FROM return_requests rr
       LEFT JOIN orders o ON o.id = rr.order_id
       LEFT JOIN customers c ON c.id = rr.customer_id
       ORDER BY rr.created_at DESC, rr.id DESC
       LIMIT 100`
    );

    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        requestNumber: r.request_number,
        orderNumber: r.order_number,
        customerName: `${r.first_name || ""} ${r.last_name || ""}`.trim(),
        customerEmail: r.customer_email,
        status: r.status,
        reason: r.reason,
        refundAmount: r.refund_amount !== null ? Number(r.refund_amount) : 0,
        createdAt: r.created_at,
      })),
      "Return requests fetched"
    );
  } catch (err) {
    console.error("Admin returns GET error:", err);
    return serverError("Failed to fetch return requests");
  }
}
