import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";
import { checkRateLimit, checkRateLimitDistributed, getClientIp } from "../lib/rate-limit";
import { timingSafeHexCompare, verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature } from "../lib/razorpay";
import { hasAnyPermission, isAccessTokenVersionValid, isAdminUser, signAccessToken, verifyAccessToken } from "../lib/auth";

test("getClientIp ignores spoofed X-Real-IP unless TRUST_X_REAL_IP=true", () => {
  const prevTrustXReal = process.env.TRUST_X_REAL_IP;
  const prevTrustProxy = process.env.TRUST_PROXY_HEADERS;
  try {
    delete process.env.TRUST_X_REAL_IP;
    delete process.env.TRUST_PROXY_HEADERS;

    const req = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: {
        "x-real-ip": "198.51.100.99",
        "x-forwarded-for": "203.0.113.10, 10.0.0.2",
      },
    });
    assert.equal(getClientIp(req), "10.0.0.2");

    process.env.TRUST_X_REAL_IP = "true";
    assert.equal(getClientIp(req), "198.51.100.99");

    process.env.TRUST_PROXY_HEADERS = "false";
    assert.equal(getClientIp(req), "direct-client");
  } finally {
    if (prevTrustXReal === undefined) delete process.env.TRUST_X_REAL_IP;
    else process.env.TRUST_X_REAL_IP = prevTrustXReal;
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = prevTrustProxy;
  }
});

test("timingSafeHexCompare validates equal strings and rejects tampered/unequal values", () => {
  assert.equal(timingSafeHexCompare("abcdef1234", "abcdef1234"), true);
  assert.equal(timingSafeHexCompare("abcdef1234", "abcdef1235"), false);
  assert.equal(timingSafeHexCompare("abcdef1234", "abcdef"), false);
  assert.equal(timingSafeHexCompare("", ""), false);
});

test("RBAC helpers block ROLE_CUSTOMER and inactive staff from admin access", () => {
  const customer = {
    id: 1,
    email: "cust@example.com",
    firstName: "C",
    lastName: "U",
    phone: null,
    isActive: true,
    roles: ["ROLE_CUSTOMER"],
    permissions: ["ORDER_VIEW"],
  };
  assert.equal(isAdminUser(customer), false);
  assert.equal(hasAnyPermission(customer, "ORDER_VIEW"), false);

  const inactiveAdmin = {
    ...customer,
    isActive: false,
    roles: ["ROLE_SUPER_ADMIN"],
  };
  assert.equal(isAdminUser(inactiveAdmin), false);
  assert.equal(hasAnyPermission(inactiveAdmin, "ORDER_VIEW"), false);
});

test("JWT signAccessToken and verifyAccessToken reject tampered tokens and enforce HS256", async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "0123456789abcdef0123456789abcdef_test_secret";
  try {
    const token = await signAccessToken("user@example.com", ["ROLE_CUSTOMER"]);
    const verified = await verifyAccessToken(token);
    assert.ok(verified);
    assert.equal(verified?.sub, "user@example.com");

    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.invalid_signature_part`;
    assert.equal(await verifyAccessToken(tampered), null);

    // Unsigned 'alg: none' token must be rejected
    const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    assert.equal(await verifyAccessToken(`${noneHeader}.${parts[1]}.`), null);
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});

test("Per-account rate limiting blocks targeted brute-force across rotating IPs when keyed by account", () => {
  const uniqueKey = `victim-${Date.now()}@example.com`;
  for (let i = 0; i < 3; i++) {
    const req = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: { "x-forwarded-for": `198.51.100.${i + 10}` },
    });
    const res = checkRateLimit(req, "test-acct-rl", 3, 60_000, uniqueKey, true);
    assert.equal(res.allowed, true);
  }
  const req4 = new NextRequest("http://localhost:8080/api/v1/auth/login", {
    headers: { "x-forwarded-for": "198.51.100.99" },
  });
  assert.equal(checkRateLimit(req4, "test-acct-rl", 3, 60_000, uniqueKey, true).allowed, false);
});

test("Razorpay signature verification rejects tampered order/payment/webhook payloads", () => {
  assert.equal(verifyRazorpayPaymentSignature("order_1", "pay_1", "bad_sig", "secret_123"), false);
  assert.equal(verifyRazorpayWebhookSignature('{"event":"payment.captured"}', "bad_sig", "whsec_123"), false);
});

test("Access JWT embeds tv and jti and isAccessTokenVersionValid rejects outdated token versions", async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "0123456789abcdef0123456789abcdef_test_secret";
  try {
    const tokenV1 = await signAccessToken("user@example.com", ["ROLE_CUSTOMER"], undefined, 1);
    const payloadV1 = await verifyAccessToken(tokenV1);
    assert.ok(payloadV1);
    assert.equal(payloadV1?.tv, 1);
    assert.ok(payloadV1?.jti && payloadV1.jti.length > 10);

    assert.equal(isAccessTokenVersionValid(payloadV1?.tv, 1), true);
    assert.equal(isAccessTokenVersionValid(payloadV1?.tv, 2), false);
    assert.equal(isAccessTokenVersionValid(undefined, 2), false);

    // Tokens missing tv or jti must be rejected by verifyAccessToken
    const secretBytes = new TextEncoder().encode(process.env.JWT_SECRET);
    const missingTvJti = await new SignJWT({ roles: ["ROLE_CUSTOMER"] })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user@example.com")
      .setIssuedAt()
      .setExpirationTime("60s")
      .sign(secretBytes);
    assert.equal(await verifyAccessToken(missingTvJti), null);
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});

test("Staff admin granular permissions isolate VIEW_ANALYTICS from STORE_SETTINGS_EDIT while allowing Super Admin", () => {
  const staffAnalyst = {
    id: 10,
    email: "analyst@novapetzlife.com",
    firstName: "A",
    lastName: "B",
    phone: null,
    isActive: true,
    roles: ["ROLE_STAFF_ADMIN"],
    permissions: ["VIEW_ANALYTICS"],
  };
  assert.equal(hasAnyPermission(staffAnalyst, ["VIEW_ANALYTICS"]), true);
  assert.equal(hasAnyPermission(staffAnalyst, ["STORE_SETTINGS_EDIT", "MANAGE_DELIVERY"]), false);
  assert.equal(hasAnyPermission(staffAnalyst, ["MANAGE_PRICING"]), false);

  const superAdmin = { ...staffAnalyst, roles: ["ROLE_SUPER_ADMIN"], permissions: [] };
  assert.equal(hasAnyPermission(superAdmin, ["STORE_SETTINGS_EDIT"]), true);
});

test("checkRateLimitDistributed fails safe to in-memory limiter when Redis is unreachable", async () => {
  const prevUrl = process.env.REDIS_REST_URL;
  const prevTok = process.env.REDIS_REST_TOKEN;
  process.env.REDIS_REST_URL = "http://127.0.0.1:59999";
  process.env.REDIS_REST_TOKEN = "dummy";
  try {
    const key = `redis-fallback-${Date.now()}`;
    const req = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: { "x-forwarded-for": "198.51.100.77" },
    });
    const r1 = await checkRateLimitDistributed(req, key, 1, 60_000);
    assert.equal(r1.allowed, true);
    assert.equal(r1.store, "memory");

    const r2 = await checkRateLimitDistributed(req, key, 1, 60_000);
    assert.equal(r2.allowed, false);
    assert.equal(r2.store, "memory");
  } finally {
    if (prevUrl === undefined) delete process.env.REDIS_REST_URL;
    else process.env.REDIS_REST_URL = prevUrl;
    if (prevTok === undefined) delete process.env.REDIS_REST_TOKEN;
    else process.env.REDIS_REST_TOKEN = prevTok;
  }
});
