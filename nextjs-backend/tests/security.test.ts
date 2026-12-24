import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  checkRateLimitDistributed,
  getClientIp,
} from "../lib/rate-limit";
import { buildAuthResponsePayload, extractBearerToken } from "../lib/auth";
import {
  clearAccessCookie,
  getAccessCookieName,
  setAccessCookie,
} from "../lib/session-activity";

test("getClientIp ignores X-Real-IP unless TRUST_X_REAL_IP=true and uses rightmost X-Forwarded-For hop", () => {
  const prevTrustRealIp = process.env.TRUST_X_REAL_IP;
  delete process.env.TRUST_X_REAL_IP;
  try {
    const reqSpoofed = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 203.0.113.55",
      },
    });
    assert.equal(getClientIp(reqSpoofed), "203.0.113.55");

    const reqUntrustedRealIp = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: {
        "x-real-ip": "198.51.100.10",
        "x-forwarded-for": "1.2.3.4, 203.0.113.55",
      },
    });
    assert.equal(getClientIp(reqUntrustedRealIp), "203.0.113.55");

    process.env.TRUST_X_REAL_IP = "true";
    assert.equal(getClientIp(reqUntrustedRealIp), "198.51.100.10");
  } finally {
    if (prevTrustRealIp === undefined) delete process.env.TRUST_X_REAL_IP;
    else process.env.TRUST_X_REAL_IP = prevTrustRealIp;
  }
});

test("getClientIp ignores forwarding headers when TRUST_PROXY_HEADERS=false", () => {
  const prev = process.env.TRUST_PROXY_HEADERS;
  process.env.TRUST_PROXY_HEADERS = "false";
  try {
    const req = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: {
        "x-real-ip": "198.51.100.10",
        "x-forwarded-for": "1.2.3.4",
      },
    });
    assert.equal(getClientIp(req), "direct-client");
  } finally {
    if (prev === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = prev;
  }
});

test("checkRateLimit enforces limit even when leftmost X-Forwarded-For is rotated", () => {
  const key = `sec-test-${Date.now()}`;
  for (let i = 0; i < 3; i++) {
    const req = new NextRequest("http://localhost:8080/api/v1/auth/forgot-password", {
      headers: {
        "x-forwarded-for": `10.0.0.${i + 1}, 198.51.100.77`,
      },
    });
    const res = checkRateLimit(req, key, 3, 60_000);
    assert.equal(res.allowed, true);
  }

  const blockedReq = new NextRequest("http://localhost:8080/api/v1/auth/forgot-password", {
    headers: {
      "x-forwarded-for": "10.0.0.99, 198.51.100.77",
    },
  });
  const blocked = checkRateLimit(blockedReq, key, 3, 60_000);
  assert.equal(blocked.allowed, false);
});

test("checkRateLimitDistributed fails safe to in-memory limiter when Redis is unavailable", async () => {
  const key = `dist-test-${Date.now()}`;
  for (let i = 0; i < 2; i++) {
    const req = new NextRequest("http://localhost:8080/api/v1/auth/login", {
      headers: { "x-real-ip": "203.0.113.88" },
    });
    const res = await checkRateLimitDistributed(req, key, 2, 60_000);
    assert.equal(res.allowed, true);
    assert.equal(res.store, "memory");
  }
  const blockedReq = new NextRequest("http://localhost:8080/api/v1/auth/login", {
    headers: { "x-real-ip": "203.0.113.88" },
  });
  const blocked = await checkRateLimitDistributed(blockedReq, key, 2, 60_000);
  assert.equal(blocked.allowed, false);
});

test("buildAuthResponsePayload never exposes refreshToken in JSON body", () => {
  const payload = buildAuthResponsePayload({
    accessToken: "jwt-access-token",
    refreshToken: "secret-refresh-token",
    user: {
      id: 1,
      email: "user@example.com",
      firstName: "Test",
      lastName: "User",
      phone: "9876543210",
      isActive: true,
      roles: ["ROLE_CUSTOMER"],
      permissions: [],
    },
  });
  assert.equal("refreshToken" in payload, false);
  assert.equal(payload.accessToken, "jwt-access-token");
});

test("extractBearerToken isolates customer and admin cookies by X-Auth-Portal", () => {
  const req = new NextRequest("http://localhost:8080/api/v1/auth/me", {
    headers: {
      cookie: "nova_cust_at=cust-tok; nova_admin_at=admin-tok",
      "x-auth-portal": "ADMIN",
    },
  });
  assert.equal(extractBearerToken(req), "admin-tok");

  const custReq = new NextRequest("http://localhost:8080/api/v1/auth/me", {
    headers: {
      cookie: "nova_cust_at=cust-tok; nova_admin_at=admin-tok",
    },
  });
  assert.equal(extractBearerToken(custReq), "cust-tok");

  // Regression: missing customer cookie must NEVER fall back to admin cookie
  const adminOnlyCookieOnCustomer = new NextRequest("http://localhost:8080/api/v1/auth/me", {
    headers: {
      cookie: "nova_admin_at=admin-tok",
      "x-auth-portal": "CUSTOMER",
    },
  });
  assert.equal(extractBearerToken(adminOnlyCookieOnCustomer), null);

  const adminOnlyCookieNoHeader = new NextRequest("http://localhost:8080/api/v1/customer/profile", {
    headers: {
      cookie: "nova_admin_at=admin-tok",
    },
  });
  assert.equal(extractBearerToken(adminOnlyCookieNoHeader), null);

  const custOnlyCookieOnAdmin = new NextRequest("http://localhost:8080/api/v1/admin/dashboard", {
    headers: {
      cookie: "nova_cust_at=cust-tok",
    },
  });
  assert.equal(extractBearerToken(custOnlyCookieOnAdmin), null);

  // Route classification must take precedence over untrusted X-Auth-Portal header
  const spoofedAdminHeaderOnCustomerRoute = new NextRequest("http://localhost:8080/api/v1/customer/profile", {
    headers: {
      cookie: "nova_admin_at=admin-tok",
      "x-auth-portal": "ADMIN",
    },
  });
  assert.equal(extractBearerToken(spoofedAdminHeaderOnCustomerRoute), null);

  const spoofedCustomerHeaderOnAdminRoute = new NextRequest("http://localhost:8080/api/v1/admin/dashboard", {
    headers: {
      cookie: "nova_cust_at=cust-tok",
      "x-auth-portal": "CUSTOMER",
    },
  });
  assert.equal(extractBearerToken(spoofedCustomerHeaderOnAdminRoute), null);
});

test("setAccessCookie and clearAccessCookie configure HttpOnly portal-isolated cookies", () => {
  const res = NextResponse.json({ ok: true });
  setAccessCookie(res, "ADMIN", "admin-jwt", 900);
  const adminCookie = res.cookies.get(getAccessCookieName("ADMIN"));
  assert.equal(adminCookie?.value, "admin-jwt");
  assert.equal(adminCookie?.httpOnly, true);
  assert.equal(adminCookie?.path, "/api/v1");

  clearAccessCookie(res, "ADMIN");
  const cleared = res.cookies.get(getAccessCookieName("ADMIN"));
  assert.equal(cleared?.value, "");
  assert.equal(cleared?.maxAge, 0);
});
