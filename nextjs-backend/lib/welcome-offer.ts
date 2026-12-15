import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { queryOne } from "./db";
import { round2 } from "./gst";

export interface WelcomeOfferConfigDto {
  id: number;
  isEnabled: boolean;
  couponCode: string;
  discountPercentage: number;
  title: string;
  description: string;
  validFrom: Date | null;
  validUntil: Date | null;
}

export interface WelcomeEvalResult {
  isWelcomeCode: boolean;
  valid: boolean;
  couponCode: string;
  discountPercentage: number;
  discountAmount: number;
  title: string;
  description: string;
  message: string;
  alreadyRedeemed?: boolean;
}

export function mapWelcomeConfigRow(row: RowDataPacket | null): WelcomeOfferConfigDto | null {
  if (!row) return null;
  return {
    id: Number(row.id),
    isEnabled: Boolean(row.is_enabled),
    couponCode: String(row.coupon_code || "").trim().toUpperCase(),
    discountPercentage: Number(row.discount_percentage || 0),
    title: String(row.title || "WELCOME TO OUR STORE!"),
    description: String(
      row.description ||
        `Enjoy ${Number(row.discount_percentage || 0)}% OFF on your first order.`
    ),
    validFrom: row.valid_from ? new Date(row.valid_from) : null,
    validUntil: row.valid_until ? new Date(row.valid_until) : null,
  };
}

export function isWelcomeConfigActive(cfg: WelcomeOfferConfigDto | null): {
  active: boolean;
  reason: string;
} {
  if (!cfg || !cfg.isEnabled) {
    return { active: false, reason: "Welcome offer is currently disabled" };
  }
  if (!cfg.couponCode || cfg.discountPercentage <= 0) {
    return { active: false, reason: "Welcome offer is not configured" };
  }
  const now = Date.now();
  if (cfg.validFrom && cfg.validFrom.getTime() > now) {
    return { active: false, reason: "Welcome offer is not yet active" };
  }
  if (cfg.validUntil && cfg.validUntil.getTime() < now) {
    return { active: false, reason: "This welcome coupon has expired" };
  }
  return { active: true, reason: "Active" };
}

export async function getLatestWelcomeConfig(
  conn?: PoolConnection
): Promise<WelcomeOfferConfigDto | null> {
  if (conn) {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
    );
    return mapWelcomeConfigRow(rows[0] || null);
  }
  const row = await queryOne<RowDataPacket>(
    "SELECT * FROM welcome_offer_config ORDER BY id DESC LIMIT 1"
  );
  return mapWelcomeConfigRow(row || null);
}

export async function hasCustomerRedeemedWelcome(
  params: {
    customerId: number;
    userId?: number | null;
    email?: string | null;
  },
  conn?: PoolConnection
): Promise<boolean> {
  const sql = `SELECT COUNT(*) AS cnt FROM welcome_offer_redemptions
               WHERE customer_id = ? OR (? IS NOT NULL AND user_id = ?) OR (? IS NOT NULL AND LOWER(normalized_email) = LOWER(?))`;
  const args = [
    params.customerId,
    params.userId ?? null,
    params.userId ?? null,
    params.email ?? null,
    params.email ?? null,
  ];
  if (conn) {
    const [rows] = await conn.query<(RowDataPacket & { cnt: number })[]>(sql, args);
    return Number(rows[0]?.cnt || 0) > 0;
  }
  const row = await queryOne<RowDataPacket & { cnt: number }>(sql, args);
  return Number(row?.cnt || 0) > 0;
}

export async function evaluateWelcomeCouponCode(params: {
  code: string;
  subtotal: number;
  customerId: number | null;
  userId?: number | null;
  email?: string | null;
  conn?: PoolConnection;
}): Promise<WelcomeEvalResult> {
  const normalizedCode = params.code.trim().toUpperCase();
  const cfg = await getLatestWelcomeConfig(params.conn);

  if (!cfg || !cfg.couponCode || cfg.couponCode !== normalizedCode) {
    return {
      isWelcomeCode: false,
      valid: false,
      couponCode: normalizedCode,
      discountPercentage: 0,
      discountAmount: 0,
      title: "",
      description: "",
      message: "Not a welcome coupon",
    };
  }

  const activeCheck = isWelcomeConfigActive(cfg);
  if (!activeCheck.active) {
    return {
      isWelcomeCode: true,
      valid: false,
      couponCode: cfg.couponCode,
      discountPercentage: cfg.discountPercentage,
      discountAmount: 0,
      title: cfg.title,
      description: cfg.description,
      message: activeCheck.reason,
    };
  }

  if (params.customerId === null) {
    return {
      isWelcomeCode: true,
      valid: false,
      couponCode: cfg.couponCode,
      discountPercentage: cfg.discountPercentage,
      discountAmount: 0,
      title: cfg.title,
      description: cfg.description,
      message: "Please log in to use your first-time welcome coupon",
    };
  }

  const redeemed = await hasCustomerRedeemedWelcome(
    {
      customerId: params.customerId,
      userId: params.userId,
      email: params.email,
    },
    params.conn
  );

  if (redeemed) {
    return {
      isWelcomeCode: true,
      valid: false,
      alreadyRedeemed: true,
      couponCode: cfg.couponCode,
      discountPercentage: cfg.discountPercentage,
      discountAmount: 0,
      title: cfg.title,
      description: cfg.description,
      message: "You have already redeemed your first-time welcome offer",
    };
  }

  const discountAmount = round2(
    (Math.max(0, params.subtotal) * cfg.discountPercentage) / 100
  );

  return {
    isWelcomeCode: true,
    valid: true,
    couponCode: cfg.couponCode,
    discountPercentage: cfg.discountPercentage,
    discountAmount,
    title: cfg.title,
    description: cfg.description,
    message: `First-time welcome offer (${cfg.discountPercentage}% OFF) applied!`,
  };
}

export async function recordWelcomeRedemptionTx(
  conn: PoolConnection,
  params: {
    customerId: number;
    userId: number;
    email: string;
    phone?: string | null;
    orderId: number;
    couponCode: string;
    discountApplied: number;
  }
): Promise<void> {
  // Serialize concurrent attempts for the same customer
  await conn.query("SELECT id FROM customers WHERE id = ? FOR UPDATE", [
    params.customerId,
  ]);

  const [existingRows] = await conn.query<
    (RowDataPacket & { id: number; order_id: number })[]
  >(
    `SELECT id, order_id FROM welcome_offer_redemptions
     WHERE customer_id = ? OR user_id = ? OR LOWER(normalized_email) = LOWER(?)
     LIMIT 1 FOR UPDATE`,
    [params.customerId, params.userId, params.email]
  );

  if (existingRows.length > 0) {
    if (Number(existingRows[0].order_id) === Number(params.orderId)) {
      return; // Idempotent replay for the same order
    }
    throw new Error(
      "WELCOME_ALREADY_REDEEMED:You have already redeemed your first-time welcome offer"
    );
  }

  await conn.execute(
    `INSERT INTO welcome_offer_redemptions (
      customer_id, user_id, normalized_email, normalized_phone,
      order_id, coupon_code_used, discount_applied, redeemed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      params.customerId,
      params.userId,
      params.email.toLowerCase(),
      params.phone || null,
      params.orderId,
      params.couponCode.trim().toUpperCase(),
      params.discountApplied,
    ]
  );
}
