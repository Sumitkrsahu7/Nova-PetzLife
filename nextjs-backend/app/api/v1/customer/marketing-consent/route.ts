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

const consentSchema = z.object({
  whatsappOptIn: z.boolean(),
  whatsappPhone: z.string().max(20).optional().nullable(),
  pushOptIn: z.boolean().optional(),
  consentSource: z.string().max(60).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM customer_marketing_consents WHERE customer_id = ? LIMIT 1",
      [ctx.customerId]
    );

    if (!row) {
      return ok(
        {
          whatsappOptIn: false,
          whatsappPhone: ctx.user.phone,
          whatsappConsentedAt: null,
          whatsappWithdrawnAt: null,
          pushOptIn: false,
        },
        "Marketing consent fetched"
      );
    }

    return ok(
      {
        whatsappOptIn: Boolean(row.whatsapp_opt_in),
        whatsappPhone: row.whatsapp_phone,
        whatsappConsentedAt: row.whatsapp_consented_at,
        whatsappWithdrawnAt: row.whatsapp_withdrawn_at,
        pushOptIn: Boolean(row.push_opt_in),
      },
      "Marketing consent fetched"
    );
  } catch (err) {
    console.error("Get consent error:", err);
    return serverError("Failed to fetch marketing consent");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = consentSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid marketing consent payload");
    }

    const d = parsed.data;
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";
    const phone = d.whatsappPhone || ctx.user.phone || null;

    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM customer_marketing_consents WHERE customer_id = ? LIMIT 1",
      [ctx.customerId]
    );

    if (existing) {
      await execute(
        `UPDATE customer_marketing_consents
         SET whatsapp_opt_in = ?,
             whatsapp_phone = ?,
             whatsapp_consented_at = IF(? = 1, COALESCE(whatsapp_consented_at, NOW()), whatsapp_consented_at),
             whatsapp_withdrawn_at = IF(? = 0, NOW(), NULL),
             consent_source = ?,
             consent_ip = ?,
             push_opt_in = COALESCE(?, push_opt_in),
             push_consented_at = IF(? = 1, COALESCE(push_consented_at, NOW()), push_consented_at),
             updated_at = NOW()
         WHERE id = ?`,
        [
          d.whatsappOptIn ? 1 : 0,
          phone,
          d.whatsappOptIn ? 1 : 0,
          d.whatsappOptIn ? 1 : 0,
          d.consentSource || "WEB_ACCOUNT",
          ip,
          d.pushOptIn !== undefined ? (d.pushOptIn ? 1 : 0) : null,
          d.pushOptIn ? 1 : 0,
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO customer_marketing_consents (
          customer_id, whatsapp_opt_in, whatsapp_phone,
          whatsapp_consented_at, whatsapp_withdrawn_at,
          consent_source, consent_ip, push_opt_in, push_consented_at, updated_at
        ) VALUES (?, ?, ?, IF(? = 1, NOW(), NULL), IF(? = 0, NOW(), NULL), ?, ?, ?, IF(? = 1, NOW(), NULL), NOW())`,
        [
          ctx.customerId,
          d.whatsappOptIn ? 1 : 0,
          phone,
          d.whatsappOptIn ? 1 : 0,
          d.whatsappOptIn ? 1 : 0,
          d.consentSource || "WEB_ACCOUNT",
          ip,
          d.pushOptIn ? 1 : 0,
          d.pushOptIn ? 1 : 0,
        ]
      );
    }

    return ok(
      {
        whatsappOptIn: d.whatsappOptIn,
        whatsappPhone: phone,
        pushOptIn: d.pushOptIn ?? false,
      },
      "Marketing consent updated"
    );
  } catch (err) {
    console.error("Update consent error:", err);
    return serverError("Failed to update marketing consent");
  }
}
