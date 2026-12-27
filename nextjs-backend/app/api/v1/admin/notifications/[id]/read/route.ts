import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid notification ID");
  const notifId = Number(id);

  try {
    const exists = await queryOne<RowDataPacket>(
      "SELECT id FROM admin_notifications WHERE id = ? LIMIT 1",
      [notifId]
    );
    if (!exists) return notFound("Notification not found");

    await execute(
      `INSERT INTO admin_notification_reads (notification_id, user_id, read_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE read_at = COALESCE(read_at, NOW())`,
      [notifId, auth.user.id]
    );

    return ok({ id: notifId, isRead: true }, "Notification marked as read");
  } catch (err) {
    console.error("Admin notification read POST error:", err);
    return serverError("Failed to mark notification as read");
  }
}
