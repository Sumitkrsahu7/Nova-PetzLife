import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const typeFilter = (sp.get("type") || "ALL").toUpperCase();
    const statusFilter = (sp.get("status") || "ALL").toUpperCase();
    const unreadOnly = sp.get("unreadOnly") === "true";
    const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 50)));

    const where: string[] = ["1=1"];
    const params: unknown[] = [auth.user.id];

    if (typeFilter === "EXPIRY") {
      where.push("n.alert_type IN ('EXPIRY_90D', 'EXPIRY_60D', 'EXPIRY_30D', 'EXPIRY_7D', 'EXPIRY_TODAY')");
    } else if (typeFilter === "EXPIRED") {
      where.push("n.alert_type = 'EXPIRED'");
    } else if (typeFilter === "LOW_STOCK") {
      where.push("n.alert_type IN ('LOW_STOCK', 'CRITICAL', 'OUT_OF_STOCK')");
    }

    if (statusFilter !== "ALL") {
      where.push("n.status = ?");
      params.push(statusFilter);
    }
    if (unreadOnly) {
      where.push("r.read_at IS NULL");
    }

    const rows = await query<RowDataPacket[]>(
      `SELECT n.id, n.alert_type, n.severity, n.product_id, n.variant_id, n.batch_id, n.inventory_id,
              n.title, n.message, n.expiry_date, n.affected_quantity, n.threshold_days,
              n.status, n.resolved_at, n.created_at, n.updated_at,
              r.read_at, r.acknowledged_at
       FROM admin_notifications n
       LEFT JOIN admin_notification_reads r
         ON r.notification_id = n.id AND r.user_id = ?
       WHERE ${where.join(" AND ")}
       ORDER BY FIELD(n.status, 'ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'),
                FIELD(n.severity, 'CRITICAL', 'WARNING', 'INFO'),
                n.updated_at DESC
       LIMIT ${limit}`,
      params
    );

    const unreadRow = await queryOne<(RowDataPacket & { cnt: number })>(
      `SELECT COUNT(*) AS cnt
       FROM admin_notifications n
       LEFT JOIN admin_notification_reads r
         ON r.notification_id = n.id AND r.user_id = ?
       WHERE n.status IN ('ACTIVE', 'ACKNOWLEDGED') AND r.read_at IS NULL`,
      [auth.user.id]
    );

    return ok(
      {
        unreadCount: Number(unreadRow?.cnt || 0),
        items: rows.map((row) => ({
          id: Number(row.id),
          alertType: row.alert_type,
          severity: row.severity,
          productId: Number(row.product_id),
          variantId: row.variant_id !== null && row.variant_id !== undefined ? Number(row.variant_id) : null,
          batchId: row.batch_id !== null && row.batch_id !== undefined ? Number(row.batch_id) : null,
          inventoryId: row.inventory_id !== null && row.inventory_id !== undefined ? Number(row.inventory_id) : null,
          title: row.title,
          message: row.message,
          expiryDate: row.expiry_date,
          affectedQuantity: Number(row.affected_quantity || 0),
          thresholdDays: row.threshold_days !== null && row.threshold_days !== undefined ? Number(row.threshold_days) : null,
          status: row.status,
          isRead: Boolean(row.read_at),
          readAt: row.read_at || null,
          acknowledgedAt: row.acknowledged_at || null,
          resolvedAt: row.resolved_at || null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      },
      "Notifications fetched"
    );
  } catch (err) {
    console.error("Admin notifications GET error:", err);
    return serverError("Failed to fetch notifications");
  }
}
