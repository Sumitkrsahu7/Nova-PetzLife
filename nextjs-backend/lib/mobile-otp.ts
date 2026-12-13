import crypto from "crypto";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
export const MOBILE_OTP_COOLDOWN_SECONDS = 60;

let mobileTableEnsured = false;

export async function ensureMobileOtpTable(): Promise<void> {
  if (mobileTableEnsured) return;
  await execute(`
    CREATE TABLE IF NOT EXISTS mobile_otp_verifications (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      phone VARCHAR(15) NOT NULL,
      purpose VARCHAR(40) NOT NULL,
      otp_hash VARCHAR(64) NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      is_verified TINYINT(1) NOT NULL DEFAULT 0,
      is_used TINYINT(1) NOT NULL DEFAULT 0,
      resend_available_at DATETIME NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mob_phone_purpose (phone, purpose)
    )
  `);
  mobileTableEnsured = true;
}

export function normalizeIndianMobile(raw: string): string {
  return String(raw || "").trim();
}

export function isValidIndianMobile(raw: string): boolean {
  return INDIAN_MOBILE_REGEX.test(normalizeIndianMobile(raw));
}

function hashOtp(otp: string): string {
  return crypto.createHash("sha256").update(otp.trim()).digest("hex");
}

async function sendSmsOtp(
  phone10: string,
  otp: string
): Promise<{ sent: boolean; channel: string }> {
  // 1. MSG91 Flow / OTP API
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    try {
      const res = await fetch("https://control.msg91.com/api/v5/otp", {
        method: "POST",
        headers: {
          authkey: process.env.MSG91_AUTH_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          template_id: process.env.MSG91_TEMPLATE_ID,
          mobile: `91${phone10}`,
          otp,
        }),
      });
      if (res.ok) return { sent: true, channel: "MSG91" };
    } catch (e) {
      console.error("MSG91 SMS error:", e);
    }
  }

  // 2. Fast2SMS API
  if (process.env.FAST2SMS_API_KEY) {
    try {
      const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: {
          authorization: process.env.FAST2SMS_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          route: "otp",
          variables_values: otp,
          numbers: phone10,
        }),
      });
      if (res.ok) return { sent: true, channel: "FAST2SMS" };
    } catch (e) {
      console.error("Fast2SMS error:", e);
    }
  }

  // 3. Twilio REST API
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    try {
      const auth = Buffer.from(
        `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
      ).toString("base64");
      const params = new URLSearchParams({
        To: `+91${phone10}`,
        From: process.env.TWILIO_FROM_NUMBER,
        Body: `Your Nova PetzLife verification OTP is ${otp}. Valid for 10 minutes.`,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        }
      );
      if (res.ok) return { sent: true, channel: "TWILIO" };
    } catch (e) {
      console.error("Twilio SMS error:", e);
    }
  }

  // Never expose OTP in production logs
  if (process.env.NODE_ENV !== "production") {
    console.info(`[DEV MOBILE OTP] (REGISTER) to ${phone10}: ${otp}`);
  }
  return { sent: false, channel: "SMS_GATEWAY_NOT_CONFIGURED" };
}

export async function issueMobileOtp(
  phone10: string,
  purpose = "REGISTER"
): Promise<{
  ok: boolean;
  retryAfterSeconds?: number;
  sent?: boolean;
  channel?: string;
  reason?: string;
}> {
  await ensureMobileOtpTable();

  if (!isValidIndianMobile(phone10)) {
    return {
      ok: false,
      reason: "Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9).",
    };
  }

  const recent = await queryOne<
    RowDataPacket & { seconds_left: number }
  >(
    `SELECT TIMESTAMPDIFF(SECOND, NOW(), resend_available_at) AS seconds_left
     FROM mobile_otp_verifications
     WHERE phone = ? AND purpose = ? AND is_used = 0 AND resend_available_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [phone10, purpose]
  );

  if (recent && Number(recent.seconds_left) > 0) {
    return {
      ok: false,
      retryAfterSeconds: Number(recent.seconds_left),
      reason: `Please wait ${recent.seconds_left}s before requesting another OTP.`,
    };
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpHash = hashOtp(otp);

  await execute(
    "UPDATE mobile_otp_verifications SET is_used = 1 WHERE phone = ? AND purpose = ? AND is_used = 0",
    [phone10, purpose]
  );

  await execute(
    `INSERT INTO mobile_otp_verifications
       (phone, purpose, otp_hash, attempts, is_verified, is_used, resend_available_at, expires_at, created_at)
     VALUES (?, ?, ?, 0, 0, 0, DATE_ADD(NOW(), INTERVAL ? SECOND), DATE_ADD(NOW(), INTERVAL 10 MINUTE), NOW())`,
    [phone10, purpose, otpHash, MOBILE_OTP_COOLDOWN_SECONDS]
  );

  const delivery = await sendSmsOtp(phone10, otp);
  return { ok: true, sent: delivery.sent, channel: delivery.channel };
}

export async function verifyMobileOtp(
  phone10: string,
  purpose: string,
  otp: string,
  consume: boolean
): Promise<{ ok: boolean; reason?: string }> {
  await ensureMobileOtpTable();

  if (!isValidIndianMobile(phone10)) {
    return { ok: false, reason: "Invalid 10-digit mobile number." };
  }

  const row = await queryOne<
    RowDataPacket & { id: number; otp_hash: string; attempts: number }
  >(
    `SELECT id, otp_hash, attempts
     FROM mobile_otp_verifications
     WHERE phone = ? AND purpose = ? AND is_used = 0 AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [phone10, purpose]
  );

  if (!row) {
    return { ok: false, reason: "Mobile OTP expired or not requested. Please request a new OTP." };
  }

  if (Number(row.attempts) >= 5) {
    return { ok: false, reason: "Too many invalid OTP attempts. Please request a new OTP." };
  }

  const candidate = Buffer.from(hashOtp(otp), "hex");
  const expected = Buffer.from(String(row.otp_hash), "hex");
  const matches = candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);

  if (!matches) {
    await execute(
      "UPDATE mobile_otp_verifications SET attempts = attempts + 1 WHERE id = ?",
      [row.id]
    );
    return { ok: false, reason: "Invalid mobile OTP code." };
  }

  if (consume) {
    await execute(
      "UPDATE mobile_otp_verifications SET is_verified = 1, is_used = 1 WHERE id = ?",
      [row.id]
    );
  } else {
    await execute(
      "UPDATE mobile_otp_verifications SET is_verified = 1 WHERE id = ?",
      [row.id]
    );
  }
  return { ok: true };
}
