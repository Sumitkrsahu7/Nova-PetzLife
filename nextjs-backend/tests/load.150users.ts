import crypto from "node:crypto";
import bcrypt from "bcrypt";
import mysql from "mysql2/promise";

const BASE = process.env.TEST_BASE_URL || "http://localhost:8081";
const DB_URL =
  process.env.DATABASE_URL ||
  "mysql://novapetz:Mysql%40321@localhost:3306/nova_petzlife";
const CONCURRENCY = 150;

interface StepMetric {
  ok: number;
  fail: number;
  statuses: Record<number, number>;
  latenciesMs: number[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.floor((p / 100) * sorted.length)
  );
  return Math.round(sorted[idx]);
}

function summarize(name: string, m: StepMetric) {
  const s = [...m.latenciesMs].sort((a, b) => a - b);
  const avg = s.length
    ? Math.round(s.reduce((a, b) => a + b, 0) / s.length)
    : 0;
  console.log(
    `${name.padEnd(20)} | ok=${String(m.ok).padStart(3)} fail=${String(
      m.fail
    ).padStart(3)} | avg=${avg}ms p50=${percentile(
      s,
      50
    )}ms p95=${percentile(s, 95)}ms p99=${percentile(s, 99)}ms max=${
      s.length ? Math.round(s[s.length - 1]) : 0
    }ms | statuses=${JSON.stringify(m.statuses)}`
  );
}

async function timedFetch(
  path: string,
  init: RequestInit,
  metric: StepMetric
) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}${path}`, init);
    const dt = performance.now() - t0;
    metric.latenciesMs.push(dt);
    metric.statuses[res.status] = (metric.statuses[res.status] || 0) + 1;
    const json = await res.json().catch(() => null);
    if (res.ok && json?.success !== false) {
      metric.ok += 1;
    } else {
      metric.fail += 1;
    }
    return { status: res.status, json };
  } catch {
    const dt = performance.now() - t0;
    metric.latenciesMs.push(dt);
    metric.statuses[0] = (metric.statuses[0] || 0) + 1;
    metric.fail += 1;
    return { status: 0, json: null };
  }
}

async function main() {
  const runId = crypto.randomBytes(3).toString("hex");
  const conn = await mysql.createConnection(DB_URL);

  // Pick one active product and ensure temporary stock >= 200
  const [prodRows] = await conn.query<
    (mysql.RowDataPacket & { id: number; name: string })[]
  >(
    "SELECT p.id, p.name FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.is_active = 1 AND COALESCE(p.is_archived,0) = 0 LIMIT 1"
  );
  if (prodRows.length === 0) throw new Error("No active products in DB");
  const targetProductId = Number(prodRows[0].id);

  const [invRows] = await conn.query<
    (mysql.RowDataPacket & {
      id: number;
      variant_id: number | null;
      available_stock: number;
      reserved_stock: number;
    })[]
  >(
    "SELECT id, variant_id, available_stock, reserved_stock FROM inventory WHERE product_id = ? ORDER BY available_stock DESC LIMIT 1",
    [targetProductId]
  );
  const invRow = invRows[0];
  const origAvail = Number(invRow.available_stock);
  const origReserved = Number(invRow.reserved_stock);
  const targetVariantId =
    invRow.variant_id !== null ? Number(invRow.variant_id) : null;

  // Seed 150 users cleanly
  const pwHash = await bcrypt.hash("LoadTest123!", 10);
  const [roleRows] = await conn.query<(mysql.RowDataPacket & { id: number })[]>(
    "SELECT id FROM roles WHERE name = 'ROLE_CUSTOMER' LIMIT 1"
  );
  const customerRoleId = Number(roleRows[0].id);

  const createdUserIds: number[] = [];
  const createdCustomerIds: number[] = [];
  const emails: string[] = [];

  try {
    await conn.execute(
      "UPDATE inventory SET available_stock = ? WHERE id = ?",
      [origAvail + CONCURRENCY + 50, invRow.id]
    );

    for (let i = 1; i <= CONCURRENCY; i++) {
      const email = `load_${runId}_${i}@example.com`;
      emails.push(email);
      const [uRes] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at) VALUES (?, ?, 'Load', ?, ?, 1, NOW(), NOW())",
        [email, pwHash, `User${i}`, `99000${String(i).padStart(5, "0")}`]
      );
      const uid = uRes.insertId;
      createdUserIds.push(uid);
      await conn.execute(
        "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [uid, customerRoleId]
      );
      const [cRes] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at) VALUES (?, ?, ?, 'Load', ?, 0, NOW(), NOW())",
        [uid, email, `99000${String(i).padStart(5, "0")}`, `User${i}`]
      );
      createdCustomerIds.push(cRes.insertId);
    }

    const mLogin: StepMetric = { ok: 0, fail: 0, statuses: {}, latenciesMs: [] };
    const mBrowse: StepMetric = { ok: 0, fail: 0, statuses: {}, latenciesMs: [] };
    const mCart: StepMetric = { ok: 0, fail: 0, statuses: {}, latenciesMs: [] };
    const mPreview: StepMetric = { ok: 0, fail: 0, statuses: {}, latenciesMs: [] };
    const mCheckout: StepMetric = { ok: 0, fail: 0, statuses: {}, latenciesMs: [] };

    console.log(
      `\nStarting ${CONCURRENCY}-user concurrent load test against ${BASE}...`
    );
    const tStart = performance.now();

    await Promise.all(
      emails.map(async (email, idx) => {
        const fakeIp = `10.10.${Math.floor(idx / 250)}.${(idx % 250) + 1}`;
        const commonHeaders = {
          "Content-Type": "application/json",
          "X-Forwarded-For": fakeIp,
        };

        // 1. Login
        const loginRes = await timedFetch(
          "/api/v1/auth/login",
          {
            method: "POST",
            headers: commonHeaders,
            body: JSON.stringify({ email, password: "LoadTest123!" }),
          },
          mLogin
        );
        const token = loginRes.json?.data?.token as string | undefined;
        if (!token) return;

        const authHeaders = {
          ...commonHeaders,
          Authorization: `Bearer ${token}`,
        };

        // 2. Browse products
        await timedFetch(
          "/api/v1/products?size=12",
          { method: "GET", headers: authHeaders },
          mBrowse
        );

        // 3. Add to cart
        const cartRes = await timedFetch(
          "/api/v1/cart/items",
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
              productId: targetProductId,
              variantId: targetVariantId,
              quantity: 1,
            }),
          },
          mCart
        );
        if (cartRes.status !== 200) return;

        // 4. Pricing preview (COD)
        await timedFetch(
          "/api/v1/cart/pricing-preview?paymentMethod=COD",
          { method: "GET", headers: authHeaders },
          mPreview
        );

        // 5. Place Order (Checkout COD)
        await timedFetch(
          "/api/v1/orders/checkout",
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
              paymentMethod: "COD",
              deliveryAddress: {
                recipientName: `Load User ${idx + 1}`,
                phone: `99000${String(idx + 1).padStart(5, "0")}`,
                addressLine1: "Kuravankonam Junction",
                city: "Thiruvananthapuram",
                state: "Kerala",
                postalCode: "695003",
                latitude: 8.5241,
                longitude: 76.9366,
              },
            }),
          },
          mCheckout
        );
      })
    );

    const totalSec = ((performance.now() - tStart) / 1000).toFixed(2);
    const totalReqs =
      mLogin.latenciesMs.length +
      mBrowse.latenciesMs.length +
      mCart.latenciesMs.length +
      mPreview.latenciesMs.length +
      mCheckout.latenciesMs.length;
    const rps = (totalReqs / Number(totalSec)).toFixed(1);

    console.log(`\n=== 150 CONCURRENT USERS RESULTS (${totalSec}s total, ${totalReqs} requests, ${rps} req/s) ===`);
    summarize("1. Login", mLogin);
    summarize("2. Browse Products", mBrowse);
    summarize("3. Add to Cart", mCart);
    summarize("4. Pricing Preview", mPreview);
    summarize("5. Checkout Order", mCheckout);
  } finally {
    // Restore original inventory & clean up all temporary load-test rows
    await conn.execute(
      "UPDATE inventory SET available_stock = ?, reserved_stock = ? WHERE id = ?",
      [origAvail, origReserved, invRow.id]
    );
    if (createdCustomerIds.length > 0) {
      const ph = createdCustomerIds.map(() => "?").join(",");
      await conn.execute(
        `DELETE FROM welcome_offer_redemptions WHERE customer_id IN (${ph})`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM order_status_history WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (${ph}))`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (${ph}))`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM orders WHERE customer_id IN (${ph})`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id IN (${ph}))`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM carts WHERE customer_id IN (${ph})`,
        createdCustomerIds
      );
      await conn.execute(
        `DELETE FROM customers WHERE id IN (${ph})`,
        createdCustomerIds
      );
    }
    if (createdUserIds.length > 0) {
      const ph = createdUserIds.map(() => "?").join(",");
      await conn.execute(
        `DELETE FROM refresh_tokens WHERE user_id IN (${ph})`,
        createdUserIds
      );
      await conn.execute(
        `DELETE FROM user_roles WHERE user_id IN (${ph})`,
        createdUserIds
      );
      await conn.execute(
        `DELETE FROM users WHERE id IN (${ph})`,
        createdUserIds
      );
    }
    await conn.end();
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
