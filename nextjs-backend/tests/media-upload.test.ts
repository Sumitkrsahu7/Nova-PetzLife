import test from "node:test";
import assert from "node:assert/strict";
import { resolvePublicMediaUrl } from "../lib/media-storage";

function makeHeaders(map: Record<string, string>): Pick<Headers, "get"> {
  const lower = Object.fromEntries(
    Object.entries(map).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    get(name: string) {
      return lower[name.toLowerCase()] ?? null;
    },
  };
}

test("resolvePublicMediaUrl uses remote PUBLIC_API_URL when configured", () => {
  const prev = process.env.PUBLIC_API_URL;
  process.env.PUBLIC_API_URL = "https://nova-petzlife.onrender.com/";
  try {
    const url = resolvePublicMediaUrl("prod-123.jpg", makeHeaders({ host: "internal:8080" }));
    assert.equal(url, "https://nova-petzlife.onrender.com/api/v1/media/products/prod-123.jpg");
  } finally {
    if (prev === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = prev;
  }
});

test("resolvePublicMediaUrl respects x-forwarded-host and x-forwarded-proto over localhost PUBLIC_API_URL", () => {
  const prev = process.env.PUBLIC_API_URL;
  process.env.PUBLIC_API_URL = "http://localhost:8080";
  try {
    const url = resolvePublicMediaUrl(
      "prod-456.png",
      makeHeaders({
        "x-forwarded-host": "nova-petzlife.onrender.com",
        "x-forwarded-proto": "https",
        host: "127.0.0.1:8080",
      })
    );
    assert.equal(url, "https://nova-petzlife.onrender.com/api/v1/media/products/prod-456.png");
  } finally {
    if (prev === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = prev;
  }
});

test("resolvePublicMediaUrl rejects malformed host headers and falls back to relative media route", () => {
  const prev = process.env.PUBLIC_API_URL;
  delete process.env.PUBLIC_API_URL;
  try {
    const url = resolvePublicMediaUrl(
      "prod-789.webp",
      makeHeaders({ host: "evil.com/path?x=1" })
    );
    assert.equal(url, "/api/v1/media/products/prod-789.webp");
  } finally {
    if (prev === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = prev;
  }
});

test("resolvePublicMediaUrl rejects untrusted x-forwarded-host spoofing", () => {
  const prev = process.env.PUBLIC_API_URL;
  delete process.env.PUBLIC_API_URL;
  try {
    const url = resolvePublicMediaUrl(
      "prod-999.jpg",
      makeHeaders({
        "x-forwarded-host": "attacker.example.com",
        "x-forwarded-proto": "https",
        host: "nova-petzlife.onrender.com",
      })
    );
    assert.equal(url, "/api/v1/media/products/prod-999.jpg");
  } finally {
    if (prev === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = prev;
  }
});
