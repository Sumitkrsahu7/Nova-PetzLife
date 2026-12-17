import crypto from "crypto";

export function timingSafeHexCompare(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(a, "utf8"),
      Buffer.from(b, "utf8")
    );
  } catch {
    return false;
  }
}

export function verifyRazorpayPaymentSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string,
  keySecret = process.env.RAZORPAY_KEY_SECRET || ""
): boolean {
  if (!keySecret || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return false;
  }
  const payload = `${razorpayOrderId}|${razorpayPaymentId}`;
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(payload)
    .digest("hex");
  return timingSafeHexCompare(expected, razorpaySignature);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || ""
): boolean {
  if (!webhookSecret || !signatureHeader || !rawBody) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  return timingSafeHexCompare(expected, signatureHeader);
}

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function isRazorpaySimulationEnabled(): boolean {
  if (isRazorpayConfigured()) {
    return false;
  }
  if (process.env.RAZORPAY_SIMULATION_MODE === "true") {
    return true;
  }
  if (process.env.RAZORPAY_SIMULATION_MODE === "false") {
    return false;
  }
  return process.env.NODE_ENV !== "production";
}

function getSimulationSecret(): string {
  const base = process.env.RAZORPAY_SIMULATION_SECRET || process.env.JWT_SECRET || "nova_local_sim_key";
  return `${base}|rzp_sim_v1`;
}

export function createSimulatedOrderToken(
  orderNumber: string,
  gatewayOrderId: string,
  customerId: number
): string {
  return crypto
    .createHmac("sha256", getSimulationSecret())
    .update(`${orderNumber}|${gatewayOrderId}|${customerId}`)
    .digest("hex");
}

export function verifySimulatedOrderToken(
  orderNumber: string,
  gatewayOrderId: string,
  customerId: number,
  token: string
): boolean {
  if (!token || !orderNumber || !gatewayOrderId || !customerId) return false;
  const expected = createSimulatedOrderToken(orderNumber, gatewayOrderId, customerId);
  return timingSafeHexCompare(expected, token);
}

export async function createRazorpayGatewayOrder(params: {
  amountInRupees: number;
  receipt: string;
  currency?: string;
}) {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  if (!keyId || !keySecret) {
    throw new Error("RAZORPAY_NOT_CONFIGURED");
  }

  const amountPaise = Math.round(params.amountInRupees * 100);
  if (amountPaise < 100) {
    throw new Error("INVALID_PAYMENT_AMOUNT");
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: params.currency || "INR",
      receipt: params.receipt,
      payment_capture: 1,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("Razorpay create order failed:", res.status, errText);
    throw new Error("RAZORPAY_GATEWAY_ERROR");
  }

  const data = (await res.json()) as {
    id: string;
    amount: number;
    currency: string;
    receipt: string;
    status: string;
  };
  return {
    gatewayOrderId: data.id,
    amountPaise: data.amount,
    currency: data.currency,
    keyId,
  };
}
