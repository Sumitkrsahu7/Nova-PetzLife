import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin, requireAdminPermission } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const settingsSchema = z.object({
  expiryThresholds: z.array(z.coerce.number().int().min(0).max(365)).min(1).max(10),
  emailEnabled: z.boolean(),
  recipientRoles: z.array(z.string().trim().min(1).max(60)).min(1),
  recipientEmails: z.array(z.string().email().max(150)).optional().default([]),
  dailyDigestEnabled: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM inventory_alert_settings WHERE id = 1 LIMIT 1"
    );
    const runs = await query<RowDataPacket[]>(
      "SELECT id, trigger_source, triggered_by, status, alerts_created, alerts_resolved, emails_sent, email_error, started_at, finished_at FROM inventory_alert_runs ORDER BY id DESC LIMIT 10"
    );

    const parseArr = (raw: unknown, fallback: unknown[]) => {
      try {
        const v = JSON.parse(String(raw || ""));
        return Array.isArray(v) ? v : fallback;
      } catch {
        return fallback;
      }
    };

    return ok(
      {
        expiryThresholds: parseArr(row?.expiry_thresholds_json, [90, 60, 30, 7, 0]),
        emailEnabled: Boolean(row?.email_enabled),
        recipientRoles: parseArr(row?.recipient_roles_json, ["ROLE_SUPER_ADMIN", "ROLE_STAFF_ADMIN"]),
        recipientEmails: parseArr(row?.recipient_emails_json, []),
        dailyDigestEnabled: row ? Boolean(row.daily_digest_enabled) : true,
        lastRunAt: row?.last_run_at || null,
        lastRunStatus: row?.last_run_status || null,
        lastRunSummary: row?.last_run_summary || null,
        recentRuns: runs.map((r) => ({
          id: Number(r.id),
          triggerSource: r.trigger_source,
          triggeredBy: r.triggered_by,
          status: r.status,
          alertsCreated: Number(r.alerts_created || 0),
          alertsResolved: Number(r.alerts_resolved || 0),
          emailsSent: Number(r.emails_sent || 0),
          emailError: r.email_error || null,
          startedAt: r.started_at,
          finishedAt: r.finished_at,
        })),
      },
      "Notification settings fetched"
    );
  } catch (err) {
    console.error("Notification settings GET error:", err);
    return serverError("Failed to load notification settings");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "STORE_SETTINGS_EDIT",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(
      parsed.error.issues[0]?.message || "Invalid notification settings",
      parsed.error.flatten().fieldErrors
    );
  }

  const d = parsed.data;
  const uniqueThresholds = Array.from(new Set(d.expiryThresholds)).sort((a, b) => b - a);
  const uniqueRoles = Array.from(new Set(d.recipientRoles));
  const uniqueEmails = Array.from(new Set(d.recipientEmails.map((e) => e.trim().toLowerCase())));

  try {
    await execute(
      `INSERT INTO inventory_alert_settings
         (id, expiry_thresholds_json, email_enabled, recipient_roles_json, recipient_emails_json, daily_digest_enabled)
       VALUES (1, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         expiry_thresholds_json = VALUES(expiry_thresholds_json),
         email_enabled = VALUES(email_enabled),
         recipient_roles_json = VALUES(recipient_roles_json),
         recipient_emails_json = VALUES(recipient_emails_json),
         daily_digest_enabled = VALUES(daily_digest_enabled),
         updated_at = NOW()`,
      [
        JSON.stringify(uniqueThresholds),
        d.emailEnabled ? 1 : 0,
        JSON.stringify(uniqueRoles),
        JSON.stringify(uniqueEmails),
        d.dailyDigestEnabled ? 1 : 0,
      ]
    );

    return ok(
      {
        expiryThresholds: uniqueThresholds,
        emailEnabled: d.emailEnabled,
        recipientRoles: uniqueRoles,
        recipientEmails: uniqueEmails,
        dailyDigestEnabled: d.dailyDigestEnabled,
      },
      "Notification settings updated"
    );
  } catch (err) {
    console.error("Notification settings PUT error:", err);
    return serverError("Failed to update notification settings");
  }
}
