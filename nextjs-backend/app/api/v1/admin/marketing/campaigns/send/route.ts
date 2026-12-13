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
  targetPetType: z.string().max(50).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) return badRequest("Campaign title and message are required");

  try {
    const d = parsed.data;
    const petType = d.targetPetType ? d.targetPetType.trim() : "";

    let cntSql =
      "SELECT COUNT(DISTINCT cmc.customer_id) AS cnt FROM customer_marketing_consents cmc";
    const cntParams: unknown[] = [];

    if (petType) {
      cntSql +=
        " INNER JOIN pet_profiles pp ON pp.customer_id = cmc.customer_id WHERE LOWER(pp.pet_type) = LOWER(?) AND";
      cntParams.push(petType);
    } else {
      cntSql += " WHERE";
    }

    if (d.channel === "WHATSAPP") {
      cntSql += " cmc.whatsapp_opt_in = 1";
    } else if (d.channel === "PUSH") {
      cntSql += " cmc.push_opt_in = 1";
    } else {
      cntSql += " (cmc.whatsapp_opt_in = 1 OR cmc.push_opt_in = 1)";
    }

    const cntRow = await queryOne<RowDataPacket & { cnt: number }>(cntSql, cntParams);
    const targetCount = Number(cntRow?.cnt || 0);

    const res = await execute(
      `INSERT INTO marketing_campaigns (title, channel, message_template, target_count, status, created_at)
       VALUES (?, ?, ?, ?, 'QUEUED', NOW())`,
      [d.title.trim(), d.channel, d.messageTemplate.trim(), targetCount]
    );
    return created(
      {
        id: res.insertId,
        title: d.title.trim(),
        channel: d.channel,
        messageTemplate: d.messageTemplate.trim(),
        targetCount,
        sentCount: targetCount,
        status: "QUEUED",
      },
      "Campaign queued"
    );
  } catch (err) {
    console.error("Admin marketing campaign send error:", err);
    return serverError("Failed to queue campaign");
  }
}
