import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const BASE = process.env.TEST_BASE_URL || "http://localhost:8080";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

test("Full E2E: User + Super Admin + Sub-Admin + Hacker Penetration Suite", async (t) => {
  const rand = crypto.randomBytes(4).toString("hex");
  const custEmail = `e2ecust_${rand}@example.com`;
  const subAdminEmail = `e2esub_${rand}@example.com`;

  let custToken = "";
  let custId = 0;
  let superToken = "";
  let subAdminId = 0;
  let subAdminToken = "";
  let createdProductId = 0;
  let createdOrderId = 0;
  let createdOrderNumber = "";
  let boughtProductId = 0;
  let boughtVariantId: number | null = null;

  await t.test("1. Customer Journey: Register, Profile, Address, Pet, Cart, Checkout, Review, Support, Delete Account", async () => {
    // Register (also test Role Injection / Mass Assignment!)
    const custPhone = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    await api("/api/v1/auth/register/send-mobile-otp", { method: "POST", body: JSON.stringify({ phone: custPhone }) });
    const otpConn = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      const h = crypto.createHash("sha256").update("123456").digest("hex");
      await otpConn.execute("UPDATE mobile_otp_verifications SET otp_hash = ? WHERE phone = ? AND purpose = 'REGISTER' AND is_used = 0", [h, custPhone]);
    } finally { await otpConn.end(); }

    const reg = await api("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: custEmail,
        password: "UserPass123!",
        firstName: "E2E",
        lastName: "Customer",
        phone: custPhone,
        otp: "123456",
        roles: ["ROLE_SUPER_ADMIN"], // Hacker attempt: mass assignment
      }),
    });
    assert.equal(reg.status, 201);
    assert.deepEqual(reg.json.data.roles, ["ROLE_CUSTOMER"]);
    custToken = reg.json.data.token;
    custId = reg.json.data.userId;

    // Profile GET + PUT
    const prof = await api("/api/v1/customer/profile", {
      method: "PUT",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ firstName: "E2EUpdated", lastName: "Customer", phone: "9876500002" }),
    });
    assert.equal(prof.status, 200);

    // Address add
    const addr = await api("/api/v1/customer/addresses", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({
        recipientName: "E2E Parent",
        phone: "9876500002",
        addressLine1: "Kuravankonam",
        city: "Thiruvananthapuram",
        state: "Kerala",
        postalCode: "695003",
        latitude: 8.5241,
        longitude: 76.9366,
        isDefault: true,
      }),
    });
    assert.equal(addr.status, 201);
    const addressId = addr.json.data.id;

    // Pet add
    const pet = await api("/api/v1/customer/pets", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ petName: "Rocky", petType: "DOG", breed: "Beagle" }),
    });
    assert.equal(pet.status, 201);

    // Find in-stock product
    const prods = await api("/api/v1/products?size=20");
    assert.equal(prods.status, 200);
    const p = (prods.json.data.content as Array<{
      id: number;
      inStock: boolean;
      variants: Array<{ id: number; availableStock: number }>;
    }>).find((x) => x.inStock);
    assert.ok(p);
    boughtProductId = p.id;
    boughtVariantId = p.variants.find((v) => v.availableStock > 0)?.id ?? null;

    // Add to cart
    const addCart = await api("/api/v1/cart/items", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ productId: boughtProductId, variantId: boughtVariantId, quantity: 1 }),
    });
    assert.equal(addCart.status, 200);

    // Checkout with saved addressId
    const co = await api("/api/v1/orders/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ addressId, paymentMethod: "COD" }),
    });
    assert.equal(co.status, 201);
    createdOrderId = co.json.data.id;
    createdOrderNumber = co.json.data.orderNumber;

    // Track order & view customer orders
    const tr = await api(`/api/v1/orders/${createdOrderNumber}/track`);
    assert.equal(tr.status, 200);
    const myOrders = await api("/api/v1/customer/orders", {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(myOrders.status, 200);
    assert.ok(myOrders.json.data.content.length >= 1);

    // Submit review (should be verified purchase!)
    const rev = await api(`/api/v1/products/${boughtProductId}/reviews`, {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ rating: 5, title: "Great", comment: "My dog loved it!" }),
    });
    assert.equal(rev.status, 201);
    assert.equal(rev.json.data.isVerifiedPurchase, true);

    // Create support ticket
    const tkt = await api("/api/v1/customer/support/tickets", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ subject: "Delivery question", message: "When will my order arrive?" }),
    });
    assert.equal(tkt.status, 201);

    // Delete customer account
    const delAcc = await api("/api/v1/customer/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(delAcc.status, 200);

    // Deleted account cannot log in again
    const relogin = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: custEmail, password: "UserPass123!" }),
    });
    assert.equal(relogin.status, 401);
  });

  await t.test("2. Super Admin + Sub-Admin Lifecycle: Create Sub-Admin, Product CRUD, RBAC boundaries, Delete Sub-Admin", async () => {
    const adminEmail = process.env.TEST_ADMIN_EMAIL || "test@gmail.com";
    const adminPassword = process.env.TEST_ADMIN_PASSWORD || "Test@123";
    const loginSuper = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    assert.equal(loginSuper.status, 200);
    superToken = loginSuper.json.data.token;

    // Super Admin creates Sub-Admin
    const createSub = await api("/api/v1/admin/staff", {
      method: "POST",
      headers: { Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        email: subAdminEmail,
        password: "SubAdminPass123!",
        firstName: "Sub",
        lastName: "Admin",
      }),
    });
    assert.equal(createSub.status, 201);
    subAdminId = createSub.json.data.id;

    // Sub-Admin logs in
    const loginSub = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: subAdminEmail, password: "SubAdminPass123!" }),
    });
    assert.equal(loginSub.status, 200);
    subAdminToken = loginSub.json.data.token;

    // Sub-Admin CANNOT manage staff accounts (403)
    const subStaffAttempt = await api("/api/v1/admin/staff", {
      headers: { Authorization: `Bearer ${subAdminToken}` },
    });
    assert.equal(subStaffAttempt.status, 403);

    // Sub-Admin without PRODUCT_CREATE CANNOT add a product (403)
    const deniedProd = await api("/api/v1/admin/products", {
      method: "POST",
      headers: { Authorization: `Bearer ${subAdminToken}` },
      body: JSON.stringify({
        name: `Denied Treat ${rand}`,
        sku: `DENY-${rand}`,
        basePrice: 499,
      }),
    });
    assert.equal(deniedProd.status, 403);

    // Super Admin grants PRODUCT_CREATE, PRODUCT_EDIT, PRODUCT_VIEW to Sub-Admin
    const grantPerms = await api(`/api/v1/admin/staff/${subAdminId}/permissions`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ permissionNames: ["PRODUCT_CREATE", "PRODUCT_EDIT", "PRODUCT_VIEW"] }),
    });
    assert.equal(grantPerms.status, 200);

    // Security: old subAdminToken must be revoked after permission change
    const revokedCheck = await api("/api/v1/admin/products", {
      method: "POST",
      headers: { Authorization: `Bearer ${subAdminToken}` },
      body: JSON.stringify({ name: "Should Reject Revoked", sku: `REV-${rand}`, basePrice: 100 }),
    });
    assert.equal(revokedCheck.status, 401);

    // Re-login to obtain fresh token with newly granted permissions
    const reloginSub = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: subAdminEmail, password: "SubAdminPass123!" }),
    });
    assert.equal(reloginSub.status, 200);
    subAdminToken = reloginSub.json.data.token;

    // Sub-Admin CAN add, update, and archive a product after permission grant
    const addProd = await api("/api/v1/admin/products", {
      method: "POST",
      headers: { Authorization: `Bearer ${subAdminToken}` },
      body: JSON.stringify({
        name: `E2E Test Dog Treat ${rand}`,
        sku: `E2E-SKU-${rand}`,
        basePrice: 499,
        initialStock: 25,
        petType: "DOG",
      }),
    });
    assert.equal(addProd.status, 201);
    createdProductId = addProd.json.data.id;

    const updProd = await api(`/api/v1/admin/products/${createdProductId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${subAdminToken}` },
      body: JSON.stringify({ name: `E2E Updated Treat ${rand}`, basePrice: 549 }),
    });
    assert.equal(updProd.status, 200);

    const archProd = await api(`/api/v1/admin/products/${createdProductId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${subAdminToken}` },
    });
    assert.equal(archProd.status, 200);

    // Super Admin deletes Sub-Admin
    const delSub = await api(`/api/v1/admin/staff/${subAdminId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.equal(delSub.status, 200);

    // Deleted Sub-Admin cannot log in
    const subRelogin = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: subAdminEmail, password: "SubAdminPass123!" }),
    });
    assert.equal(subRelogin.status, 401);
  });

  await t.test("3. Hacker Red-Team Security Checks", async () => {
    // Forged JWT (alg: none)
    const algNoneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const fakePayload = Buffer.from(JSON.stringify({ sub: "test@gmail.com", roles: ["ROLE_SUPER_ADMIN"], exp: 9999999999 })).toString("base64url");
    const forgedToken = `${algNoneHeader}.${fakePayload}.`;
    const forgeRes = await api("/api/v1/admin/dashboard", {
      headers: { Authorization: `Bearer ${forgedToken}` },
    });
    assert.equal(forgeRes.status, 401, "Forged alg:none JWT must be rejected");

    // SQL Injection in search (must execute safely as parameterized/tokenized query without dropping tables or leaking SQL errors)
    const sqliRes = await api("/api/v1/products?search=" + encodeURIComponent("' OR '1'='1; DROP TABLE users;--"));
    assert.equal(sqliRes.status, 200);
    assert.ok(Array.isArray(sqliRes.json?.data?.content));
    const healthAfterSqli = await api("/api/v1/products?size=1");
    assert.equal(healthAfterSqli.status, 200, "Database must remain intact after SQLi payload");

    // Untrusted Origin CORS check
    const corsRes = await api("/api/v1/health", {
      headers: { Origin: "https://evil-attacker.example.com" },
    });
    assert.equal(corsRes.headers.get("access-control-allow-origin"), null);

    // Negative quantity tampering in cart
    const negQty = await api("/api/v1/cart/items", {
      method: "POST",
      body: JSON.stringify({ productId: boughtProductId, quantity: -5 }),
    });
    assert.equal(negQty.status, 400);
  });

  await t.test("4. Cleanup E2E test records & restore stock", async () => {
    const dbUrl =
      process.env.DATABASE_URL ||
      "mysql://novapetz:Mysql%40321@localhost:3306/nova_petzlife";
    const conn = await mysql.createConnection(dbUrl);
    try {
      if (boughtVariantId) {
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock + 1, reserved_stock = GREATEST(0, reserved_stock - 1) WHERE variant_id = ?",
          [boughtVariantId]
        );
      } else if (boughtProductId) {
        await conn.execute(
          "UPDATE inventory SET available_stock = available_stock + 1, reserved_stock = GREATEST(0, reserved_stock - 1) WHERE product_id = ? LIMIT 1",
          [boughtProductId]
        );
      }
      if (createdOrderId) {
        await conn.execute("DELETE FROM welcome_offer_redemptions WHERE order_id = ?", [createdOrderId]);
        await conn.execute("DELETE FROM order_status_history WHERE order_id = ?", [createdOrderId]);
        await conn.execute("DELETE FROM order_items WHERE order_id = ?", [createdOrderId]);
        await conn.execute("DELETE FROM orders WHERE id = ?", [createdOrderId]);
      }
      if (createdProductId) {
        await conn.execute("DELETE FROM inventory WHERE product_id = ?", [createdProductId]);
        await conn.execute("DELETE FROM products WHERE id = ?", [createdProductId]);
      }
      if (custId) {
        await conn.execute("DELETE FROM reviews WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?)", [custId]);
        await conn.execute("DELETE FROM support_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?))", [custId]);
        await conn.execute("DELETE FROM support_tickets WHERE customer_id IN (SELECT id FROM customers WHERE user_id = ?)", [custId]);
        await conn.execute("DELETE FROM customers WHERE user_id = ?", [custId]);
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [custId]);
        await conn.execute("DELETE FROM users WHERE id = ?", [custId]);
      }
    } finally {
      await conn.end();
    }
  });
});
