import crypto from "crypto";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export type OtpPurpose = "REGISTER" | "RESET_PASSWORD";
export const EMAIL_OTP_COOLDOWN_SECONDS = Number(
  process.env.EMAIL_OTP_COOLDOWN_SECONDS || 60
);

let tableEnsured = false;

export async function ensureEmailOtpTable(): Promise<void> {
  if (tableEnsured) return;
  await execute(`
    CREATE TABLE IF NOT EXISTS email_otp_verifications (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      purpose VARCHAR(40) NOT NULL,
      otp_hash VARCHAR(64) NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      is_used TINYINT(1) NOT NULL DEFAULT 0,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_email_purpose (email, purpose)
    )
  `);
  tableEnsured = true;
}

export function hashOtp(otp: string): string {
  return crypto.createHash("sha256").update(otp.trim()).digest("hex");
}

async function sendOtpEmail(
  toEmail: string,
  otp: string,
  purpose: OtpPurpose
): Promise<{ sent: boolean; channel: string }> {
  const subject =
    purpose === "REGISTER"
      ? "Nova PetzLife — Verify Your Registration OTP"
      : "Nova PetzLife — Password Reset OTP";
  const text = `Your Nova PetzLife verification code is: ${otp}\n\nThis code is valid for 10 minutes. Do not share it with anyone.`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
      <h2 style="color: #14532d; margin-top: 0;">Nova PetzLife</h2>
      <p>${purpose === "REGISTER" ? "Use this OTP to complete your registration:" : "Use this OTP to reset your password:"}</p>
      <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #14532d; background: #f0fdf4; padding: 14px 20px; text-align: center; border-radius: 8px; margin: 16px 0;">
        ${otp}
      </div>
      <p style="font-size: 13px; color: #64748b;">This code expires in 10 minutes. If you did not request this, please ignore this email.</p>
    </div>
  `;

  // 1. SMTP (Gmail e.g. velanture@gmail.com or custom domain SMTP e.g. velanture.com)
  const smtpHost = process.env.SMTP_HOST || (process.env.SMTP_USER?.endsWith("@gmail.com") ? "smtp.gmail.com" : "");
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
      await transporter.sendMail({ from, to: toEmail, subject, text, html });
      return { sent: true, channel: "SMTP" };
    } catch (e) {
      console.error("SMTP email error:", e);
    }
  }

  // 2. Resend HTTP API (velanture.com verified domain)
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const from = process.env.EMAIL_FROM || "Nova PetzLife <noreply@velanture.com>";
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [toEmail], subject, text, html }),
      });
      if (res.ok) return { sent: true, channel: "RESEND" };
    } catch (e) {
      console.error("Resend email error:", e);
    }
  }

  if (process.env.NODE_ENV !== "production") {
    console.info(`[DEV EMAIL OTP] (${purpose}) to ${toEmail}: ${otp}`);
  }
  return { sent: false, channel: "SERVER_LOG" };
}

export async function issueEmailOtp(
  rawEmail: string,
  purpose: OtpPurpose
): Promise<{ ok: boolean; retryAfterSeconds?: number; channel: string }> {
  await ensureEmailOtpTable();
  const email = rawEmail.trim().toLowerCase();

  const recent = await queryOne<RowDataPacket & { elapsed_sec: number }>(
    `SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS elapsed_sec
     FROM email_otp_verifications
     WHERE LOWER(email) = ? AND purpose = ? AND is_used = 0
     ORDER BY id DESC LIMIT 1`,
    [email, purpose]
  );

  if (
    recent &&
    Number.isFinite(Number(recent.elapsed_sec)) &&
    Number(recent.elapsed_sec) < EMAIL_OTP_COOLDOWN_SECONDS
  ) {
    const retryAfterSeconds = Math.max(
      1,
      EMAIL_OTP_COOLDOWN_SECONDS - Number(recent.elapsed_sec)
    );
    return { ok: false, retryAfterSeconds, channel: "COOLDOWN" };
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpHash = hashOtp(otp);

  await execute(
    "UPDATE email_otp_verifications SET is_used = 1 WHERE LOWER(email) = ? AND purpose = ? AND is_used = 0",
    [email, purpose]
  );

  await execute(
    `INSERT INTO email_otp_verifications (email, purpose, otp_hash, attempts, is_used, expires_at, created_at)
     VALUES (?, ?, ?, 0, 0, DATE_ADD(NOW(), INTERVAL 10 MINUTE), NOW())`,
    [email, purpose, otpHash]
  );

  const delivery = await sendOtpEmail(email, otp, purpose);
  return { ok: true, channel: delivery.channel };
}

export async function verifyEmailOtp(
  rawEmail: string,
  purpose: OtpPurpose,
  otp: string,
  consume = true
): Promise<{ ok: boolean; reason?: string }> {
  await ensureEmailOtpTable();
  const email = rawEmail.trim().toLowerCase();
  const row = await queryOne<
    RowDataPacket & { id: number; otp_hash: string; attempts: number }
  >(
    `SELECT id, otp_hash, attempts
     FROM email_otp_verifications
     WHERE LOWER(email) = ? AND purpose = ? AND is_used = 0 AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [email, purpose]
  );

  if (!row) {
    return { ok: false, reason: "OTP expired or not requested. Please request a new OTP." };
  }

  if (Number(row.attempts) >= 5) {
    return { ok: false, reason: "Too many invalid OTP attempts. Please request a new OTP." };
  }

  const candidateHash = hashOtp(otp);
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(String(row.otp_hash), "hex");
  const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!matches) {
    await execute(
      "UPDATE email_otp_verifications SET attempts = attempts + 1 WHERE id = ?",
      [row.id]
    );
    return { ok: false, reason: "Invalid OTP code. Please check your email and try again." };
  }

  if (consume) {
    await execute("UPDATE email_otp_verifications SET is_used = 1 WHERE id = ?", [
      row.id,
    ]);
  }
  return { ok: true };
}
