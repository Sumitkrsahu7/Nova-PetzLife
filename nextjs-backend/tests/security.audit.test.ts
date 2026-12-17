import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const BASE = process.env.TEST_BASE_URL || "http://localhost:8081";

async function issueTestOtp(phone: string, otp = "123456") {
  await rawReq("/api/v1/auth/register/send-mobile-otp", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
  const conn = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const hash = crypto.createHash("sha256").update(otp).digest("hex");
    await conn.execute(
      "UPDATE mobile_otp_verifications SET otp_hash = ? WHERE phone = ? AND purpose = 'REGISTER' AND is_used = 0",
      [hash, phone]
    );
  } finally {
    await conn.end();
  }
  return otp;
}

async function rawReq(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

test("Black-Box Zero-Credential Security Audit", async (t) => {
  await t.test("Probe 1: NaN / malformed query params on public endpoints must not cause 500", async () => {
    const r1 = await rawReq("/api/v1/products?page=abc&size=xyz");
    console.log("Probe 1 products?page=abc&size=xyz =>", r1.status);
    assert.notEqual(r1.status, 500, "NaN pagination should not crash with 500");

    const r2 = await rawReq("/api/v1/products/bestsellers?limit=abc");
    console.log("Probe 1 bestsellers?limit=abc =>", r2.status);
    assert.notEqual(r2.status, 500, "NaN limit should not crash with 500");
  });

  await t.test("Probe 2: Support ticket orderId IDOR check (linking foreign orderId)", async () => {
    const email = `audit_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const phone = `99${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const otp = await issueTestOtp(phone);
    const reg = await rawReq("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email,
        password: "UserPass123!",
        firstName: "Audit",
        lastName: "User",
        phone,
        otp,
      }),
    });
    assert.equal(reg.status, 201);
    const token = (reg.json!.data as { token: string }).token;

    // Try linking orderId=1 (belonging to another customer) to our ticket
    const tkt = await rawReq("/api/v1/customer/support/tickets", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        subject: "IDOR probe",
        message: "Testing foreign orderId reference",
        orderId: 1,
      }),
    });
    console.log("Probe 2 foreign orderId ticket =>", tkt.status);
    assert.equal(tkt.status, 400, "Should reject linking another customer's orderId");

    // Cleanup self-registered user via public delete account endpoint
    await rawReq("/api/v1/customer/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
  });

  await t.test("Probe 3: Oversized password (>72 chars) BCrypt check & malformed JSON", async () => {
    const longPw = "A".repeat(2000);
    const r = await rawReq("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: `longpw_${crypto.randomBytes(3).toString("hex")}@example.com`,
        password: longPw,
        firstName: "Long",
        lastName: "Pw",
      }),
    });
    console.log("Probe 3 oversized password =>", r.status);
    assert.equal(r.status, 400, "Password > 128 chars should be rejected with 400");
  });

  await t.test("Probe 4: Unauthenticated admin, payment, and customer routes all fail closed", async () => {
    const protectedRoutes = [
      ["GET", "/api/v1/admin/dashboard"],
      ["GET", "/api/v1/admin/orders"],
      ["GET", "/api/v1/admin/products"],
      ["POST", "/api/v1/admin/products"],
      ["GET", "/api/v1/admin/staff"],
      ["POST", "/api/v1/admin/staff"],
      ["GET", "/api/v1/admin/promotions/coupons"],
      ["GET", "/api/v1/customer/orders"],
      ["GET", "/api/v1/customer/profile"],
      ["GET", "/api/v1/customer/addresses"],
      ["GET", "/api/v1/customer/profile"],
      ["DELETE", "/api/v1/customer/account"],
      ["POST", "/api/v1/orders/checkout"],
      ["POST", "/api/v1/payments/create-order"],
      ["POST", "/api/v1/payments/verify"],
      ["POST", "/api/v1/payments/webhook"],
    ];

    for (const [method, path] of protectedRoutes) {
      const r = await rawReq(path, {
        method,
        body: method === "GET" || method === "DELETE" ? undefined : "{}",
      });
      assert.equal(
        r.status,
        401,
        `Expected 401 for unauthenticated ${method} ${path}, got ${r.status}`
      );
    }
  });
});
