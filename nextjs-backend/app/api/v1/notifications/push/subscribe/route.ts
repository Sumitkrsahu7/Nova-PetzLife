import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const pushSchema = z.object({
  endpoint: z.string().url().max(500),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }),
});

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = pushSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid push subscription object is required");
    }

    const { endpoint, keys } = parsed.data;
    const endpointHash = crypto
      .createHash("sha256")
      .update(endpoint)
      .digest("hex");
    const ua = request.headers.get("user-agent")?.slice(0, 250) || null;

    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM push_subscriptions WHERE endpoint_hash = ? LIMIT 1",
      [endpointHash]
    );

    if (existing) {
      await execute(
        `UPDATE push_subscriptions
         SET customer_id = ?, p256dh_key = ?, auth_key = ?, user_agent = ?, is_active = 1, last_used_at = NOW()
         WHERE id = ?`,
        [ctx.customerId, keys.p256dh, keys.auth, ua, existing.id]
      );
    } else {
      await execute(
        `INSERT INTO push_subscriptions (customer_id, endpoint, endpoint_hash, p256dh_key, auth_key, user_agent, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NOW())`,
        [ctx.customerId, endpoint, endpointHash, keys.p256dh, keys.auth, ua]
      );
    }

    return ok({ subscribed: true }, "Push subscription saved");
  } catch (err) {
    console.error("Push subscribe error:", err);
    return serverError("Failed to save push subscription");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const endpoint = body && typeof body.endpoint === "string" ? body.endpoint : null;
    if (!endpoint) {
      return badRequest("endpoint is required");
    }

    const endpointHash = crypto
      .createHash("sha256")
      .update(endpoint)
      .digest("hex");

    await execute(
      "UPDATE push_subscriptions SET is_active = 0 WHERE endpoint_hash = ? AND customer_id = ?",
      [endpointHash, ctx.customerId]
    );

    return ok({ subscribed: false }, "Push subscription deactivated");
  } catch (err) {
    console.error("Push unsubscribe error:", err);
    return serverError("Failed to deactivate push subscription");
  }
}
