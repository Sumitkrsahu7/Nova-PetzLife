import test from "node:test";
import assert from "node:assert/strict";
import {
  buildR2ProductObjectKey,
  getMediaObjectFromR2,
  getR2MediaConfig,
  serveProductMedia,
  type R2ClientLike,
} from "../lib/r2-media";

function makeValidR2Env(overrides?: Partial<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    R2_READ_ENABLED: "true",
    R2_ACCOUNT_ID: "acct_123456",
    R2_ACCESS_KEY_ID: "r2_key_id",
    R2_SECRET_ACCESS_KEY: "r2_secret_key",
    R2_BUCKET_NAME: "nova-petzlife-staging",
    R2_KEY_PREFIX: "products",
    R2_READ_TIMEOUT_MS: "2500",
    ...overrides,
  };
}

test("getR2MediaConfig is disabled by default even when credentials are absent", () => {
  const cfg = getR2MediaConfig({ NODE_ENV: "test" });
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.valid, true);
  assert.equal(cfg.keyPrefix, "products");
  assert.equal(cfg.timeoutMs, 3000);
});

test("getR2MediaConfig validates required fields when R2_READ_ENABLED=true", () => {
  const missing = getR2MediaConfig({
    NODE_ENV: "test",
    R2_READ_ENABLED: "true",
  });
  assert.equal(missing.enabled, true);
  assert.equal(missing.valid, false);
  assert.match(missing.error ?? "", /Missing required R2 configuration/);

  const badAccount = getR2MediaConfig(
    makeValidR2Env({ R2_ACCOUNT_ID: "bad/account" })
  );
  assert.equal(badAccount.valid, false);

  const badBucket = getR2MediaConfig(
    makeValidR2Env({ R2_BUCKET_NAME: "Invalid_Bucket" })
  );
  assert.equal(badBucket.valid, false);

  const badTimeout = getR2MediaConfig(
    makeValidR2Env({ R2_READ_TIMEOUT_MS: "-10" })
  );
  assert.equal(badTimeout.valid, false);

  const valid = getR2MediaConfig(
    makeValidR2Env({ R2_KEY_PREFIX: "/staging/products/" })
  );
  assert.equal(valid.enabled, true);
  assert.equal(valid.valid, true);
  assert.equal(valid.keyPrefix, "staging/products");
});

test("buildR2ProductObjectKey normalizes prefix and rejects path traversal", () => {
  assert.equal(
    buildR2ProductObjectKey("dog-food.webp", "/prod/products/"),
    "prod/products/dog-food.webp"
  );
  assert.equal(
    buildR2ProductObjectKey("dog-food.webp", ""),
    "dog-food.webp"
  );
  assert.throws(() => buildR2ProductObjectKey("../secret.jpg", "products"));
  assert.throws(() => buildR2ProductObjectKey("a/b.jpg", "products"));
});

test("getMediaObjectFromR2 returns null when disabled or misconfigured", async () => {
  let called = false;
  const client: R2ClientLike = {
    async send() {
      called = true;
      return {};
    },
  };

  const disabledRes = await getMediaObjectFromR2("item.jpg", {
    env: { NODE_ENV: "test", R2_READ_ENABLED: "false" },
    client,
  });
  assert.equal(disabledRes, null);
  assert.equal(called, false);

  const invalidRes = await getMediaObjectFromR2("item.jpg", {
    env: { NODE_ENV: "test", R2_READ_ENABLED: "true" },
    client,
  });
  assert.equal(invalidRes, null);
  assert.equal(called, false);
});

test("getMediaObjectFromR2 streams object from R2 on hit and sets bucket/key", async () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  let capturedInput: { Bucket?: string; Key?: string } | undefined;

  const client: R2ClientLike = {
    async send(command) {
      capturedInput = command.input;
      return {
        ContentType: "image/jpeg",
        ContentLength: bytes.byteLength,
        ETag: '"abc123"',
        Body: {
          transformToWebStream() {
            return new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(bytes);
                controller.close();
              },
            });
          },
        },
      };
    },
  };

  const result = await getMediaObjectFromR2("prod-1.jpg", {
    env: makeValidR2Env(),
    client,
  });

  assert.ok(result);
  assert.equal(capturedInput?.Bucket, "nova-petzlife-staging");
  assert.equal(capturedInput?.Key, "products/prod-1.jpg");
  assert.equal(result.contentLength, 4);
  assert.ok(result.body instanceof ReadableStream);
});

test("getMediaObjectFromR2 handles NoSuchKey, timeout, and unexpected errors safely", async () => {
  const missingClient: R2ClientLike = {
    async send() {
      const err = new Error("Not found") as Error & { name: string };
      err.name = "NoSuchKey";
      throw err;
    },
  };
  assert.equal(
    await getMediaObjectFromR2("missing.png", {
      env: makeValidR2Env(),
      client: missingClient,
    }),
    null
  );

  const timeoutClient: R2ClientLike = {
    async send(_cmd, options) {
      return await new Promise((_resolve, reject) => {
        options?.abortSignal?.addEventListener("abort", () => {
          const err = new Error("The operation was aborted") as Error & {
            name: string;
          };
          err.name = "AbortError";
          reject(err);
        });
      });
    },
  };
  assert.equal(
    await getMediaObjectFromR2("slow.png", {
      env: makeValidR2Env({ R2_READ_TIMEOUT_MS: "250" }),
      client: timeoutClient,
    }),
    null
  );

  const failingClient: R2ClientLike = {
    async send() {
      throw new Error("Upstream 503");
    },
  };
  assert.equal(
    await getMediaObjectFromR2("broken.png", {
      env: makeValidR2Env(),
      client: failingClient,
    }),
    null
  );
});

test("serveProductMedia serves from R2 first and preserves response headers", async () => {
  const payload = new Uint8Array([1, 2, 3, 4]);
  let diskCalled = false;
  let dbCalled = false;

  const res = await serveProductMedia("hero.webp", {
    getFromR2: async () => ({
      body: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(payload);
          c.close();
        },
      }),
      contentLength: payload.byteLength,
    }),
    readDiskFile: async () => {
      diskCalled = true;
      return Buffer.from("disk");
    },
    getFromDb: async () => {
      dbCalled = true;
      return { mimeType: "image/webp", data: Buffer.from("db") };
    },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/webp");
  assert.equal(
    res.headers.get("Cache-Control"),
    "public, max-age=31536000, immutable"
  );
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(res.headers.get("Content-Length"), "4");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), payload);
  assert.equal(diskCalled, false);
  assert.equal(dbCalled, false);
});

test("serveProductMedia falls back from R2 miss/error to disk, then MySQL, then 404", async () => {
  let dbCalled = false;
  const diskRes = await serveProductMedia("disk-item.png", {
    getFromR2: async () => null,
    candidateDirs: ["/mock-dir"],
    readDiskFile: async () => Buffer.from("disk-bytes"),
    getFromDb: async () => {
      dbCalled = true;
      return null;
    },
  });
  assert.equal(diskRes.status, 200);
  assert.equal(diskRes.headers.get("Content-Type"), "image/png");
  assert.equal(await diskRes.text(), "disk-bytes");
  assert.equal(dbCalled, false);

  const dbRes = await serveProductMedia("db-item.jpg", {
    getFromR2: async () => {
      throw new Error("R2 threw unexpectedly");
    },
    candidateDirs: ["/mock-dir"],
    readDiskFile: async () => {
      throw new Error("ENOENT");
    },
    getFromDb: async () => ({
      mimeType: "image/jpeg",
      data: Buffer.from("mysql-bytes"),
    }),
  });
  assert.equal(dbRes.status, 200);
  assert.equal(dbRes.headers.get("Content-Type"), "image/jpeg");
  assert.equal(await dbRes.text(), "mysql-bytes");

  const notFoundRes = await serveProductMedia("missing.jpg", {
    getFromR2: async () => null,
    candidateDirs: ["/mock-dir"],
    readDiskFile: async () => {
      throw new Error("ENOENT");
    },
    getFromDb: async () => null,
  });
  assert.equal(notFoundRes.status, 404);
});

test("serveProductMedia rejects invalid filenames and unsupported extensions before storage lookup", async () => {
  let r2Called = false;
  const deps = {
    getFromR2: async () => {
      r2Called = true;
      return null;
    },
    candidateDirs: [],
    getFromDb: async () => null,
  };

  const badName = await serveProductMedia("../etc/passwd", deps);
  assert.equal(badName.status, 400);

  const dotName = await serveProductMedia(".hidden.jpg", deps);
  assert.equal(dotName.status, 400);

  const badExt = await serveProductMedia("malware.svg", deps);
  assert.equal(badExt.status, 404);
  assert.equal(r2Called, false);
});
