import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT t.*, c.email AS customer_email, c.first_name, c.last_name
       FROM support_tickets t
       LEFT JOIN customers c ON c.id = t.customer_id
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT 100`
    );

    return ok(
      rows.map((t) => ({
        id: Number(t.id),
        ticketNumber: t.ticket_number,
        customerId: Number(t.customer_id),
        customerEmail: t.customer_email,
        customerName: `${t.first_name || ""} ${t.last_name || ""}`.trim(),
        orderId: t.order_id !== null ? Number(t.order_id) : null,
        subject: t.subject,
        priority: t.priority,
        status: t.status,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
      "Support tickets fetched"
    );
  } catch (err) {
    console.error("Admin support tickets GET error:", err);
    return serverError("Failed to fetch support tickets");
  }
}
