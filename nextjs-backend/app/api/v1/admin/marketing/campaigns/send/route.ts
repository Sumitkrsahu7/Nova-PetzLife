import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const sendSchema = z.object({
  title: z.string().min(1).max(150),
  channel: z.enum(["WHATSAPP", "PUSH", "BOTH"]).default("BOTH"),
  messageTemplate: z.string().min(1).max(1000),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) return badRequest("Campaign title and message are required");

  try {
    const cntRow = await queryOne<RowDataPacket & { cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM customer_marketing_consents WHERE whatsapp_opt_in = 1 OR push_opt_in = 1"
    );
    const targetCount = Number(cntRow?.cnt || 0);
    const d = parsed.data;
    const res = await execute(
      `INSERT INTO marketing_campaigns (title, channel, message_template, target_count, status, created_at)
       VALUES (?, ?, ?, ?, 'QUEUED', NOW())`,
      [d.title.trim(), d.channel, d.messageTemplate.trim(), targetCount]
    );
    return created(
      { id: res.insertId, title: d.title, channel: d.channel, targetCount, status: "QUEUED" },
      "Campaign queued"
    );
  } catch (err) {
    console.error("Admin marketing campaign send error:", err);
    return serverError("Failed to queue campaign");
  }
}
