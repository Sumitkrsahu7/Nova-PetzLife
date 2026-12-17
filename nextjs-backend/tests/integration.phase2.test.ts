import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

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

test("Phase 2 Integration & Security Suite", async (t) => {
  const sessionA = `test-sess-a-${crypto.randomUUID()}`;
  const sessionB = `test-sess-b-${crypto.randomUUID()}`;

  // 1. Find an in-stock product from catalog
  const prodRes = await api("/api/v1/products?size=20");
  assert.equal(prodRes.status, 200);
  assert.equal(prodRes.json.success, true);
  const inStockProduct = (prodRes.json.data.content as Array<{
    id: number;
    inStock: boolean;
    basePrice: number;
    discountedPrice: number | null;
    variants: Array<{ id: number; availableStock: number }>;
  }>).find((p) => p.inStock);
  assert.ok(inStockProduct, "Expected at least one in-stock product in DB");

  const variantId =
    inStockProduct.variants.find((v) => v.availableStock > 0)?.id ?? null;

  let createdItemId = 0;

  await t.test("Cart add item ignores client price manipulation & uses DB price", async () => {
    const addRes = await api("/api/v1/cart/items", {
      method: "POST",
      headers: { "X-Session-Token": sessionA },
      body: JSON.stringify({
        productId: inStockProduct.id,
        variantId,
        quantity: 1,
        unitPrice: 0.01, // Attempted price manipulation
      }),
    });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.json.success, true);
    assert.equal(addRes.json.data.items.length, 1);
    const item = addRes.json.data.items[0];
    assert.ok(item.unitPrice >= 1, "Unit price must come from DB, not 0.01");
    createdItemId = item.id;
  });

  await t.test("Security: Guest B cannot update or delete Guest A cart item (IDOR protection)", async () => {
    const putRes = await api(`/api/v1/cart/items/${createdItemId}`, {
      method: "PUT",
      headers: { "X-Session-Token": sessionB },
      body: JSON.stringify({ quantity: 2 }),
    });
    assert.equal(putRes.status, 404);

    const delRes = await api(`/api/v1/cart/items/${createdItemId}`, {
      method: "DELETE",
      headers: { "X-Session-Token": sessionB },
    });
    assert.equal(delRes.status, 404);
  });

  await t.test("Cart pricing-preview computes UPI and COD totals server-side", async () => {
    const upiRes = await api("/api/v1/cart/pricing-preview?paymentMethod=UPI", {
      headers: { "X-Session-Token": sessionA },
    });
    assert.equal(upiRes.status, 200);
    assert.equal(upiRes.json.success, true);
    assert.equal(upiRes.json.data.selectedPaymentFee, 0);

    const codRes = await api("/api/v1/cart/pricing-preview?paymentMethod=COD", {
      headers: { "X-Session-Token": sessionA },
    });
    assert.equal(codRes.status, 200);
    assert.equal(codRes.json.success, true);
    assert.ok(codRes.json.data.codPayable >= codRes.json.data.upiPayable);
  });

  await t.test("Security: Unauthenticated /api/v1/cart/merge and /api/v1/auth/me return 401", async () => {
    const mergeRes = await api("/api/v1/cart/merge", {
      method: "POST",
      body: JSON.stringify({ sessionToken: sessionA }),
    });
    assert.equal(mergeRes.status, 401);

    const meRes = await api("/api/v1/auth/me");
    assert.equal(meRes.status, 401);
  });

  await t.test("Delivery endpoints validate bounds and compute distance", async () => {
    const badCoords = await api("/api/v1/delivery/check-eligibility", {
      method: "POST",
      body: JSON.stringify({ latitude: 999, longitude: 76.9 }),
    });
    assert.equal(badCoords.status, 400);

    const farCoords = await api("/api/v1/delivery/check-eligibility", {
      method: "POST",
      body: JSON.stringify({ latitude: 28.6139, longitude: 77.209, orderSubtotal: 1000 }),
    });
    assert.equal(farCoords.status, 200);
    assert.equal(farCoords.json.data.eligible, false);

    const slotsRes = await api("/api/v1/delivery/slots");
    assert.equal(slotsRes.status, 200);
    assert.equal(slotsRes.json.success, true);
  });

  await t.test("Coupons validate rejects fake codes and returns clean response", async () => {
    const res = await api("/api/v1/promotions/coupons/validate", {
      method: "POST",
      body: JSON.stringify({ code: "NONEXISTENT999", cartSubtotal: 1000 }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.data.valid, false);
    assert.equal(res.json.data.discountAmount, 0);
  });

  await t.test("Cleanup: Clear Guest A cart", async () => {
    const clearRes = await api("/api/v1/cart/clear", {
      method: "DELETE",
      headers: { "X-Session-Token": sessionA },
    });
    assert.equal(clearRes.status, 200);
  });
});
