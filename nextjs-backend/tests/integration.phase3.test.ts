import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const BASE = process.env.TEST_BASE_URL || process.env.BASE_URL || "http://localhost:8080";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

test("Phase 3 Checkout, Orders, Razorpay & Security Suite", async (t) => {
  const rand = crypto.randomBytes(4).toString("hex");
  const emailA = `p3usera_${rand}@example.com`;
  const emailB = `p3userb_${rand}@example.com`;

  await t.test("Security: Protected order & payment endpoints reject unauthenticated requests (401)", async () => {
    const r1 = await api("/api/v1/orders/checkout", {
      method: "POST",
      body: JSON.stringify({ paymentMethod: "COD" }),
    });
    assert.equal(r1.status, 401);

    const r2 = await api("/api/v1/customer/orders");
    assert.equal(r2.status, 401);

    const r3 = await api("/api/v1/payments/create-order", {
      method: "POST",
      body: JSON.stringify({ orderNumber: "NPL-FAKE" }),
    });
    assert.equal(r3.status, 401);

    const r4 = await api("/api/v1/payments/verify", {
      method: "POST",
      body: JSON.stringify({
        orderNumber: "NPL-FAKE",
        razorpayOrderId: "order_1",
        razorpayPaymentId: "pay_1",
        razorpaySignature: "sig_1",
      }),
    });
    assert.equal(r4.status, 401);
  });

  await t.test("Security: Razorpay webhook rejects missing or invalid X-Razorpay-Signature (401)", async () => {
    const wh = await api("/api/v1/payments/webhook", {
      method: "POST",
      headers: { "X-Razorpay-Signature": "invalid_sig" },
      body: JSON.stringify({ event: "payment.captured" }),
    });
    assert.equal(wh.status, 401);
  });

  // Register User A and User B with Mobile OTP
  async function getTestOtp(phone: string, otp = "123456") {
    await api("/api/v1/auth/register/send-mobile-otp", { method: "POST", body: JSON.stringify({ phone }) });
    const c = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      const h = crypto.createHash("sha256").update(otp).digest("hex");
      await c.execute("UPDATE mobile_otp_verifications SET otp_hash = ? WHERE phone = ? AND purpose = 'REGISTER' AND is_used = 0", [h, phone]);
    } finally { await c.end(); }
    return otp;
  }

  const phoneA = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const otpA = await getTestOtp(phoneA);
  const regA = await api("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: emailA,
      password: "TestPassword123!",
      firstName: "Phase3",
      lastName: "UserA",
      phone: phoneA,
      otp: otpA,
    }),
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.json.data.accessToken as string;
  const userAId = regA.json.data.user.id as number;

  const phoneB = `97${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const otpB = await getTestOtp(phoneB);
  const regB = await api("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: emailB,
      password: "TestPassword123!",
      firstName: "Phase3",
      lastName: "UserB",
      phone: phoneB,
      otp: otpB,
    }),
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.json.data.accessToken as string;
  const userBId = regB.json.data.user.id as number;

  // Find in-stock product
  const prodRes = await api("/api/v1/products?size=20");
  const inStockProduct = (
    prodRes.json.data.content as Array<{
      id: number;
      inStock: boolean;
      variants: Array<{ id: number; availableStock: number }>;
    }>
  ).find((p) => p.inStock);
  assert.ok(inStockProduct, "Expected an in-stock product");
  const variantId =
    inStockProduct.variants.find((v) => v.availableStock > 0)?.id ?? null;

  let orderNumber = "";
  let orderId = 0;

  await t.test("User A adds item, checks out with COD, and gets server-verified order", async () => {
    const addRes = await api("/api/v1/cart/items", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        productId: inStockProduct.id,
        variantId,
        quantity: 1,
      }),
    });
    assert.equal(addRes.status, 200);

    const coRes = await api("/api/v1/orders/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        paymentMethod: "COD",
        deliveryAddress: {
          recipientName: "Test Parent",
          phone: "9876543210",
          addressLine1: "Kuravankonam Junction",
          city: "Thiruvananthapuram",
          state: "Kerala",
          postalCode: "695003",
          latitude: 8.5241,
          longitude: 76.9366,
        },
      }),
    });
    assert.equal(coRes.status, 201);
    assert.equal(coRes.json.data.orderStatus, "CONFIRMED");
    assert.ok(coRes.json.data.finalPayableAmount > 0);
    orderNumber = coRes.json.data.orderNumber;
    orderId = coRes.json.data.id;
  });

  await t.test("Public tracking omits PII while User A sees full order and User B is blocked (IDOR)", async () => {
    const trackRes = await api(`/api/v1/orders/${orderNumber}/track`);
    assert.equal(trackRes.status, 200);
    assert.equal(trackRes.json.data.orderNumber, orderNumber);
    assert.equal(trackRes.json.data.deliveryAddress, undefined);

    const userARes = await api(`/api/v1/customer/orders/${orderNumber}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(userARes.status, 200);

    const userBOrderRes = await api(`/api/v1/customer/orders/${orderNumber}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(userBOrderRes.status, 404);

    const userBPayRes = await api(`/api/v1/payments/order/${orderNumber}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(userBPayRes.status, 404);

    const userBInvRes = await api(`/api/v1/orders/${orderNumber}/invoice`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(userBInvRes.status, 404);
  });

  await t.test("Security: Tampered Razorpay signature on /api/v1/payments/verify is rejected (400)", async () => {
    const verRes = await api("/api/v1/payments/verify", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        orderNumber,
        razorpayOrderId: "order_fake",
        razorpayPaymentId: "pay_fake",
        razorpaySignature: "tampered_signature",
      }),
    });
    assert.equal(verRes.status, 400);
  });

  // Cleanup test rows & restore inventory
  await t.test("Cleanup test order and test users", async () => {
    const dbUrl =
      process.env.DATABASE_URL ||
      "mysql://novapetz:Mysql%40321@localhost:3306/nova_petzlife";
    const conn = await mysql.createConnection(dbUrl);
    try {
      if (variantId) {
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock + 1, reserved_stock = GREATEST(0, reserved_stock - 1) WHERE variant_id = ?",
          [variantId]
        );
      } else {
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock + 1, reserved_stock = GREATEST(0, reserved_stock - 1) WHERE product_id = ? LIMIT 1",
          [inStockProduct.id]
        );
      }
      if (orderId) {
        await conn.execute("DELETE FROM welcome_offer_redemptions WHERE order_id = ?", [orderId]);
        await conn.execute("DELETE FROM coupon_usage WHERE order_id = ?", [orderId]);
        await conn.execute("DELETE FROM order_status_history WHERE order_id = ?", [orderId]);
        await conn.execute("DELETE FROM order_items WHERE order_id = ?", [orderId]);
        await conn.execute("DELETE FROM orders WHERE id = ?", [orderId]);
      }
      for (const uid of [userAId, userBId]) {
        await conn.execute("DELETE FROM refresh_tokens WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?))", [uid]);
        await conn.execute("DELETE FROM carts WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?)", [uid]);
        await conn.execute("DELETE FROM customers WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM users WHERE id = ?", [uid]);
      }
    } finally {
      await conn.end();
    }
  });
});
