import { NextRequest } from "next/server";
import { fail, ok, parseSafeInt, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { ALLOWED_TICKET_STATUSES } from "@/lib/support-tickets";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["CUSTOMER_SUPPORT_VIEW", "CUSTOMER_SUPPORT_EDIT"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const statusParam = (sp.get("status") || "ALL").trim().toUpperCase();
    const searchParam = (sp.get("search") || "").trim();
    const page = parseSafeInt(sp.get("page"), 0, 0, 10000);
    const size = parseSafeInt(sp.get("size"), 20, 1, 100);

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (statusParam && statusParam !== "ALL") {
      if ((ALLOWED_TICKET_STATUSES as readonly string[]).includes(statusParam)) {
        conditions.push("t.status = ?");
        params.push(statusParam);
      } else {
        return ok(
          {
            content: [],
            totalElements: 0,
            totalPages: 0,
            size,
            number: page,
          },
          "Support tickets fetched"
        );
      }
    }

    if (searchParam) {
      const like = `%${searchParam}%`;
      conditions.push(
        "(UPPER(t.ticket_number) LIKE UPPER(?) OR t.subject LIKE ? OR COALESCE(c.email, u.email, '') LIKE ? OR CONCAT(COALESCE(c.first_name, u.first_name, ''), ' ', COALESCE(c.last_name, u.last_name, '')) LIKE ?)"
      );
      params.push(like, like, like, like);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRow = await queryOne<RowDataPacket & { total: number }>(
      `SELECT COUNT(*) AS total
       FROM support_tickets t
       LEFT JOIN customers c ON c.id = t.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       ${whereSql}`,
      params
    );
    const totalElements = Number(countRow?.total || 0);
    const totalPages = size > 0 ? Math.ceil(totalElements / size) : 0;

    const rows = await query<RowDataPacket[]>(
      `SELECT t.*,
              COALESCE(c.email, u.email) AS customer_email,
              COALESCE(c.phone, u.phone) AS customer_phone,
              COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''), ' ', COALESCE(c.last_name,''))), ''),
                       NULLIF(TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))), ''),
                       'Customer') AS full_customer_name,
              o.order_number
       FROM support_tickets t
       LEFT JOIN customers c ON c.id = t.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN orders o ON o.id = t.order_id
       ${whereSql}
       ORDER BY t.updated_at DESC, t.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, page * size]
    );

    const content = rows.map((t) => ({
      id: Number(t.id),
      ticketNumber: t.ticket_number,
      customerId: Number(t.customer_id),
      customerEmail: t.customer_email || "",
      customerPhone: t.customer_phone || "",
      customerName: String(t.full_customer_name || "Customer").trim(),
      orderId: t.order_id !== null && t.order_id !== undefined ? Number(t.order_id) : null,
      orderNumber: t.order_number || undefined,
      subject: t.subject,
      priority: t.priority,
      status: t.status,
      assignedTo: t.assigned_to || undefined,
      messages: [],
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    }));

    return ok(
      {
        content,
        totalElements,
        totalPages,
        size,
        number: page,
      },
      "Support tickets fetched"
    );
  } catch (err) {
    console.error("Admin support tickets GET error:", err);
    return serverError("Failed to fetch support tickets");
  }
}
