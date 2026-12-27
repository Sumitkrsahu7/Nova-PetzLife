import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    await execute(
      `INSERT IGNORE INTO admin_notification_reads (notification_id, user_id, read_at)
       SELECT n.id, ?, NOW()
       FROM admin_notifications n
       WHERE n.status IN ('ACTIVE', 'ACKNOWLEDGED')`,
      [auth.user.id]
    );
    return ok({ isReadAll: true }, "All notifications marked as read");
  } catch (err) {
    console.error("Admin notifications read-all POST error:", err);
    return serverError("Failed to mark all notifications as read");
  }
}
