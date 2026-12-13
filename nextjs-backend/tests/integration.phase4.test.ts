import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const BASE = process.env.TEST_BASE_URL || "http://localhost:8081";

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

test("Phase 4 Admin RBAC, Pets, Marketing Consent & Security Suite", async (t) => {
  const rand = crypto.randomBytes(4).toString("hex");
  const emailA = `p4usera_${rand}@example.com`;
  const emailB = `p4userb_${rand}@example.com`;

  const adminEndpoints = [
    "/api/v1/admin/dashboard",
    "/api/v1/admin/orders",
    "/api/v1/admin/banners",
    "/api/v1/admin/daily-offer",
    "/api/v1/admin/payment-pricing",
    "/api/v1/admin/welcome-offer",
    "/api/v1/admin/quantity-discounts",
    "/api/v1/admin/promotions/coupons",
    "/api/v1/admin/marketing/segments",
  ];

  await t.test("Security: All Admin endpoints return 401 when unauthenticated", async () => {
    for (const ep of adminEndpoints) {
      const r = await api(ep);
      assert.equal(r.status, 401, `Expected 401 for ${ep}, got ${r.status}`);
    }
  });

  // Register Customer A and Customer B with Mobile OTP
  async function getTestOtp(phone: string, otp = "123456") {
    await api("/api/v1/auth/register/send-mobile-otp", { method: "POST", body: JSON.stringify({ phone }) });
    const c = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      const h = crypto.createHash("sha256").update(otp).digest("hex");
      await c.execute("UPDATE mobile_otp_verifications SET otp_hash = ? WHERE phone = ? AND purpose = 'REGISTER' AND is_used = 0", [h, phone]);
    } finally { await c.end(); }
    return otp;
  }

  const phoneA = `96${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const otpA = await getTestOtp(phoneA);
  const regA = await api("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: emailA,
      password: "TestPassword123!",
      firstName: "Pet",
      lastName: "ParentA",
      phone: phoneA,
      otp: otpA,
    }),
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.json.data.accessToken as string;
  const userAId = regA.json.data.user.id as number;

  const phoneB = `95${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const otpB = await getTestOtp(phoneB);
  const regB = await api("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: emailB,
      password: "TestPassword123!",
      firstName: "Pet",
      lastName: "ParentB",
      phone: phoneB,
      otp: otpB,
    }),
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.json.data.accessToken as string;
  const userBId = regB.json.data.user.id as number;

  await t.test("Security: ROLE_CUSTOMER receives 403 Forbidden on all Admin endpoints", async () => {
    for (const ep of adminEndpoints) {
      const r = await api(ep, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      assert.equal(r.status, 403, `Expected 403 for ${ep}, got ${r.status}`);
    }
  });

  let petId = 0;
  await t.test("Customer Pet CRUD + IDOR protection", async () => {
    const createRes = await api("/api/v1/customer/pets", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        petName: "Bruno",
        petType: "DOG",
        breed: "Labrador",
        lifeStage: "ADULT",
      }),
    });
    assert.equal(createRes.status, 201);
    petId = createRes.json.data.id;

    // User B cannot update or delete User A's pet
    const idorPut = await api(`/api/v1/customer/pets/${petId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ petName: "Hacked", petType: "CAT" }),
    });
    assert.equal(idorPut.status, 404);

    const idorDel = await api(`/api/v1/customer/pets/${petId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorDel.status, 404);

    const delRes = await api(`/api/v1/customer/pets/${petId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delRes.status, 200);
  });

  await t.test("Customer WhatsApp marketing consent opt-in and withdrawal", async () => {
    const optIn = await api("/api/v1/customer/marketing-consent", {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        whatsappOptIn: true,
        whatsappPhone: "9876543210",
        pushOptIn: true,
      }),
    });
    assert.equal(optIn.status, 200);
    assert.equal(optIn.json.data.whatsappOptIn, true);

    const optOut = await api("/api/v1/customer/marketing-consent", {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ whatsappOptIn: false }),
    });
    assert.equal(optOut.status, 200);
    assert.equal(optOut.json.data.whatsappOptIn, false);
  });

  await t.test("Admin user (ROLE_SUPER_ADMIN) can access dashboard and marketing segments", async () => {
    const dbUrl =
      process.env.DATABASE_URL ||
      "mysql://novapetz:Mysql%40321@localhost:3306/nova_petzlife";
    const conn = await mysql.createConnection(dbUrl);
    try {
      const [roles] = await conn.query<(mysql.RowDataPacket & { id: number })[]>(
        "SELECT id FROM roles WHERE name = 'ROLE_SUPER_ADMIN' LIMIT 1"
      );
      if (roles.length > 0) {
        await conn.execute(
          "INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)",
          [userAId, roles[0].id]
        );
      }
    } finally {
      await conn.end();
    }

    const dash = await api("/api/v1/admin/dashboard", {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(dash.status, 200);
    assert.equal(dash.json.success, true);

    const seg = await api("/api/v1/admin/marketing/segments", {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(seg.status, 200);
    assert.equal(seg.json.success, true);
  });

  await t.test("Cleanup Phase 4 test users", async () => {
    const dbUrl =
      process.env.DATABASE_URL ||
      "mysql://novapetz:Mysql%40321@localhost:3306/nova_petzlife";
    const conn = await mysql.createConnection(dbUrl);
    try {
      for (const uid of [userAId, userBId]) {
        await conn.execute(
          "DELETE FROM customer_marketing_consents WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?)",
          [uid]
        );
        await conn.execute(
          "DELETE FROM pet_profiles WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?)",
          [uid]
        );
        await conn.execute("DELETE FROM refresh_tokens WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM customers WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [uid]);
        await conn.execute("DELETE FROM users WHERE id = ?", [uid]);
      }
    } finally {
      await conn.end();
    }
  });
});
