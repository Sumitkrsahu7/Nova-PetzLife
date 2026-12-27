import { pool } from "@/lib/db";
import {
  classifyBatchExpiry,
  computeInventoryStatus,
  toUtcDateOnly,
} from "@/lib/inventory-batches";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

export interface AlertEvaluationResult {
  skippedDueToLock?: boolean;
  alertsCreatedOrUpdated: number;
  alertsResolved: number;
  emailsSent: number;
  emailError: string | null;
}

function formatReadableDate(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatExpiryPhrase(days: number): string {
  if (days < 0) return `expired ${Math.abs(days)} day(s) ago`;
  if (days === 0) return "expires today";
  if (days === 60) return "expires in 2 months";
  if (days === 30) return "expires in 1 month";
  return `expires in ${days} day(s)`;
}

async function sendStaffAlertEmail(params: {
  recipients: string[];
  alerts: Array<{ severity: string; title: string; message: string }>;
}): Promise<{ sent: number; error: string | null }> {
  if (params.recipients.length === 0 || params.alerts.length === 0) {
    return { sent: 0, error: null };
  }

  const subject = `[Nova PetzLife] Inventory Expiry & Stock Alerts (${params.alerts.length})`;
  const lines = params.alerts.slice(0, 50).map(
    (a) => `- [${a.severity}] ${a.title}: ${a.message}`
  );
  const text = `Internal Inventory Alert Summary:\n\n${lines.join("\n")}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto;">
      <h2 style="color: #14532d;">Nova PetzLife — Inventory Alert Summary</h2>
      <p>${params.alerts.length} active inventory alert(s) require attention:</p>
      <ul>
        ${params.alerts
          .slice(0, 50)
          .map((a) => `<li><strong>[${a.severity}] ${a.title}</strong>: ${a.message}</li>`)
          .join("")}
      </ul>
    </div>
  `;

  const smtpHost =
    process.env.SMTP_HOST ||
    (process.env.SMTP_USER?.endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const nodemailer = await import("nodemailer");
      const port = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.default.createTransport({
        host: smtpHost,
        port,
        secure: port === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      const from = process.env.EMAIL_FROM || `Nova PetzLife <${smtpUser}>`;
      await transporter.sendMail({
        from,
        to: params.recipients.join(", "),
        subject,
        text,
        html,
      });
      return { sent: params.recipients.length, error: null };
    } catch (err) {
      return {
        sent: 0,
        error: err instanceof Error ? err.message : "SMTP delivery failed",
      };
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const from =
        process.env.EMAIL_FROM || "Nova PetzLife <noreply@novapetzlife.com>";
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: params.recipients,
          subject,
          text,
          html,
        }),
      });
      if (res.ok) return { sent: params.recipients.length, error: null };
      return { sent: 0, error: `Resend HTTP ${res.status}` };
    } catch (err) {
      return {
        sent: 0,
        error: err instanceof Error ? err.message : "Resend delivery failed",
      };
    }
  }

  return { sent: 0, error: "Email provider not configured" };
}

export async function evaluateInventoryAlerts(options: {
  triggerSource: "SCHEDULED" | "MANUAL" | "DASHBOARD";
  triggeredBy?: string;
}): Promise<AlertEvaluationResult> {
  const conn = await pool.getConnection();
  let lockAcquired = false;
  let runId: number | null = null;

  try {
    const [lockRows] = await conn.query<(RowDataPacket & { acquired: number })[]>(
      "SELECT GET_LOCK('novapetz_inventory_alerts', 0) AS acquired"
    );
    lockAcquired = Number(lockRows[0]?.acquired) === 1;
    if (!lockAcquired) {
      return {
        skippedDueToLock: true,
        alertsCreatedOrUpdated: 0,
        alertsResolved: 0,
        emailsSent: 0,
        emailError: null,
      };
    }

    const [runRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO inventory_alert_runs (trigger_source, triggered_by, status, started_at)
       VALUES (?, ?, 'RUNNING', NOW())`,
      [options.triggerSource, options.triggeredBy || null]
    );
    runId = runRes.insertId;

    const [settingsRows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM inventory_alert_settings WHERE id = 1 LIMIT 1"
    );
    const settings = settingsRows[0];
    let thresholds: number[] = [90, 60, 30, 7, 0];
    try {
      const parsed = JSON.parse(String(settings?.expiry_thresholds_json || "[90,60,30,7,0]"));
      if (Array.isArray(parsed)) {
        thresholds = parsed
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
      }
    } catch {
      // use defaults
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const activeDedupeKeys: string[] = [];
    const newAlertsForEmail: Array<{ severity: string; title: string; message: string }> = [];
    let createdOrUpdated = 0;

    // 1. Evaluate Batch Expiry Alerts
    const [batches] = await conn.query<RowDataPacket[]>(
      `SELECT b.id AS batch_id, b.product_id, b.variant_id, b.batch_number, b.expiry_date, b.quantity,
              p.name AS product_name, pv.variant_name
       FROM inventory_batches b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN product_variants pv ON pv.id = b.variant_id
       WHERE b.is_active = 1
         AND b.quantity > 0
         AND p.is_active = 1
         AND COALESCE(p.is_archived, 0) = 0`
    );

    for (const b of batches) {
      const expStr = toUtcDateOnly(b.expiry_date);
      if (!expStr) continue;
      const cls = classifyBatchExpiry(expStr, todayStr, thresholds);
      if (cls.alertType === "HEALTHY") continue;

      const label = b.variant_name ? `${b.product_name} (${b.variant_name})` : b.product_name;
      const readableDate = formatReadableDate(expStr);
      const dedupeKey = `EXPIRY:${b.batch_id}:${cls.alertType}:${expStr}`;
      activeDedupeKeys.push(dedupeKey);

      const title =
        cls.isExpired
          ? `Expired batch: ${label}`
          : cls.daysUntilExpiry === 0
            ? `Expires today: ${label}`
            : `Expiring soon: ${label}`;

      const message = cls.isExpired
        ? `Action required: Batch ${b.batch_number} of ${label} (${b.quantity} units) expired on ${readableDate}.`
        : `${label} — Batch ${b.batch_number} (${b.quantity} units) ${formatExpiryPhrase(cls.daysUntilExpiry)} on ${readableDate}.`;

      const [existing] = await conn.query<(RowDataPacket & { id: number; status: string })[]>(
        "SELECT id, status FROM admin_notifications WHERE dedupe_key = ? LIMIT 1",
        [dedupeKey]
      );

      await conn.execute(
        `INSERT INTO admin_notifications
           (alert_type, severity, product_id, variant_id, batch_id, title, message, expiry_date, affected_quantity, threshold_days, dedupe_key, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NOW(), NOW())
         ON DUPLICATE KEY UPDATE
           severity = VALUES(severity),
           title = VALUES(title),
           message = VALUES(message),
           affected_quantity = VALUES(affected_quantity),
           status = IF(status = 'RESOLVED', 'ACTIVE', status),
           resolved_at = IF(status = 'RESOLVED', NULL, resolved_at),
           updated_at = NOW()`,
        [
          cls.alertType,
          cls.severity,
          b.product_id,
          b.variant_id || null,
          b.batch_id,
          title.slice(0, 180),
          message,
          expStr,
          Number(b.quantity),
          cls.thresholdDays,
          dedupeKey,
        ]
      );

      if (existing.length === 0 || existing[0].status === "RESOLVED") {
        createdOrUpdated++;
        newAlertsForEmail.push({ severity: cls.severity, title, message });
      }
    }

    // 2. Evaluate Low-Stock / Critical / Out-of-Stock Alerts
    const [invRows] = await conn.query<RowDataPacket[]>(
      `SELECT i.id AS inventory_id, i.product_id, i.variant_id, i.available_stock,
              i.min_stock_threshold, COALESCE(i.critical_stock_threshold, 2) AS critical_stock_threshold,
              p.name AS product_name, pv.variant_name
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       LEFT JOIN product_variants pv ON pv.id = i.variant_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0`
    );

    for (const inv of invRows) {
      const avail = Number(inv.available_stock || 0);
      const minT = Number(inv.min_stock_threshold || 5);
      const critT = Number(inv.critical_stock_threshold || 2);
      const status = computeInventoryStatus(avail, minT, critT);
      if (status === "IN_STOCK") continue;

      const label = inv.variant_name
        ? `${inv.product_name} (${inv.variant_name})`
        : inv.product_name;
      const severity = status === "LOW_STOCK" ? "WARNING" : "CRITICAL";
      const dedupeKey = `STOCK:${inv.inventory_id}:${status}`;
      activeDedupeKeys.push(dedupeKey);

      const title =
        status === "OUT_OF_STOCK"
          ? `Out of stock: ${label}`
          : status === "CRITICAL"
            ? `Critical stock: ${label}`
            : `Low stock: ${label}`;
      const message =
        status === "OUT_OF_STOCK"
          ? `Out of stock: ${label} has 0 available sellable units (minimum threshold: ${minT}).`
          : `${status === "CRITICAL" ? "Critical" : "Low"} stock: ${label} has ${avail} available unit(s). Minimum threshold: ${minT}.`;

      const [existing] = await conn.query<(RowDataPacket & { id: number; status: string })[]>(
        "SELECT id, status FROM admin_notifications WHERE dedupe_key = ? LIMIT 1",
        [dedupeKey]
      );

      await conn.execute(
        `INSERT INTO admin_notifications
           (alert_type, severity, product_id, variant_id, inventory_id, title, message, affected_quantity, dedupe_key, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NOW(), NOW())
         ON DUPLICATE KEY UPDATE
           severity = VALUES(severity),
           title = VALUES(title),
           message = VALUES(message),
           affected_quantity = VALUES(affected_quantity),
           status = IF(status = 'RESOLVED', 'ACTIVE', status),
           resolved_at = IF(status = 'RESOLVED', NULL, resolved_at),
           updated_at = NOW()`,
        [
          status,
          severity,
          inv.product_id,
          inv.variant_id || null,
          inv.inventory_id,
          title.slice(0, 180),
          message,
          avail,
          dedupeKey,
        ]
      );

      if (existing.length === 0 || existing[0].status === "RESOLVED") {
        createdOrUpdated++;
        newAlertsForEmail.push({ severity, title, message });
      }
    }

    // 3. Auto-resolve previously active alerts that are no longer triggered
    let alertsResolved = 0;
    if (activeDedupeKeys.length > 0) {
      const placeholders = activeDedupeKeys.map(() => "?").join(",");
      const [resResult] = await conn.execute<ResultSetHeader>(
        `UPDATE admin_notifications
         SET status = 'RESOLVED', resolved_at = NOW(), updated_at = NOW()
         WHERE status IN ('ACTIVE', 'ACKNOWLEDGED')
           AND dedupe_key NOT IN (${placeholders})`,
        activeDedupeKeys
      );
      alertsResolved = resResult.affectedRows;
    } else {
      const [resResult] = await conn.execute<ResultSetHeader>(
        `UPDATE admin_notifications
         SET status = 'RESOLVED', resolved_at = NOW(), updated_at = NOW()
         WHERE status IN ('ACTIVE', 'ACKNOWLEDGED')`
      );
      alertsResolved = resResult.affectedRows;
    }

    // 4. Optional Staff Email Notification (never blocks in-app alerts)
    let emailsSent = 0;
    let emailError: string | null = null;
    if (Number(settings?.email_enabled) === 1 && newAlertsForEmail.length > 0) {
      let roles: string[] = ["ROLE_SUPER_ADMIN", "ROLE_STAFF_ADMIN"];
      let extraEmails: string[] = [];
      try {
        const pr = JSON.parse(String(settings?.recipient_roles_json || "[]"));
        if (Array.isArray(pr) && pr.length > 0) roles = pr.map(String);
      } catch {
        // ignore
      }
      try {
        const pe = JSON.parse(String(settings?.recipient_emails_json || "[]"));
        if (Array.isArray(pe)) extraEmails = pe.map((e) => String(e).trim()).filter(Boolean);
      } catch {
        // ignore
      }

      const rolePlaceholders = roles.map(() => "?").join(",");
      const [staffRows] = await conn.query<(RowDataPacket & { email: string })[]>(
        `SELECT DISTINCT u.email
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.is_active = 1 AND r.name IN (${rolePlaceholders})`,
        roles
      );
      const recipients = Array.from(
        new Set([...staffRows.map((r) => r.email), ...extraEmails].filter(Boolean))
      );
      const emailRes = await sendStaffAlertEmail({
        recipients,
        alerts: newAlertsForEmail,
      });
      emailsSent = emailRes.sent;
      emailError = emailRes.error;
    }

    const summary = `createdOrUpdated=${createdOrUpdated}, resolved=${alertsResolved}, emailsSent=${emailsSent}`;
    await conn.execute(
      `UPDATE inventory_alert_runs
       SET status = 'COMPLETED', alerts_created = ?, alerts_resolved = ?, emails_sent = ?, email_error = ?, finished_at = NOW()
       WHERE id = ?`,
      [createdOrUpdated, alertsResolved, emailsSent, emailError, runId]
    );
    await conn.execute(
      `UPDATE inventory_alert_settings
       SET last_run_at = NOW(), last_run_status = 'COMPLETED', last_run_summary = ?
       WHERE id = 1`,
      [summary]
    );

    return {
      alertsCreatedOrUpdated: createdOrUpdated,
      alertsResolved,
      emailsSent,
      emailError,
    };
  } catch (err) {
    if (runId !== null) {
      await conn
        .execute(
          `UPDATE inventory_alert_runs SET status = 'FAILED', email_error = ?, finished_at = NOW() WHERE id = ?`,
          [err instanceof Error ? err.message.slice(0, 450) : "Unknown error", runId]
        )
        .catch(() => {});
    }
    throw err;
  } finally {
    if (lockAcquired) {
      await conn.query("SELECT RELEASE_LOCK('novapetz_inventory_alerts')").catch(() => {});
    }
    conn.release();
  }
}
