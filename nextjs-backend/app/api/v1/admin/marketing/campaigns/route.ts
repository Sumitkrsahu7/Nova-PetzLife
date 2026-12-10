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
      "SELECT * FROM marketing_campaigns ORDER BY created_at DESC, id DESC LIMIT 50"
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        title: r.title,
        channel: r.channel,
        messageTemplate: r.message_template,
        targetCount: Number(r.target_count || 0),
        status: r.status || "SENT",
        createdAt: r.created_at,
      })),
      "Marketing campaigns fetched"
    );
  } catch (err) {
    console.error("Admin marketing campaigns GET error:", err);
    return serverError("Failed to fetch marketing campaigns");
  }
}
