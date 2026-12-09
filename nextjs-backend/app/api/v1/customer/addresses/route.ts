import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const addressSchema = z.object({
  recipientName: z.string().min(1).max(150),
  phone: z.string().min(6).max(20),
  addressLine1: z.string().min(1).max(255),
  addressLine2: z.string().max(255).optional().nullable(),
  landmark: z.string().max(150).optional().nullable(),
  city: z.string().min(1).max(100),
  state: z.string().min(1).max(100),
  postalCode: z.string().min(3).max(20),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC",
      [ctx.customerId]
    );

    return ok(
      rows.map((a) => ({
        id: Number(a.id),
        recipientName: a.recipient_name,
        phone: a.phone,
        addressLine1: a.address_line1,
        addressLine2: a.address_line2,
        landmark: a.landmark,
        city: a.city,
        state: a.state,
        postalCode: a.postal_code,
        latitude: a.latitude !== null ? Number(a.latitude) : null,
        longitude: a.longitude !== null ? Number(a.longitude) : null,
        isDefault: Boolean(a.is_default),
        isServiceable: Boolean(a.is_serviceable),
      })),
      "Customer addresses fetched"
    );
  } catch (err) {
    console.error("Get addresses error:", err);
    return serverError("Failed to fetch addresses");
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = addressSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid address payload");

    const d = parsed.data;
    if (d.isDefault) {
      await execute(
        "UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?",
        [ctx.customerId]
      );
    }

    const res = await execute(
      `INSERT INTO customer_addresses (
        customer_id, recipient_name, phone, address_line1, address_line2,
        landmark, city, state, postal_code, latitude, longitude,
        is_default, is_serviceable, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
      [
        ctx.customerId,
        d.recipientName.trim(),
        d.phone.trim(),
        d.addressLine1.trim(),
        d.addressLine2 || null,
        d.landmark || null,
        d.city.trim(),
        d.state.trim(),
        d.postalCode.trim(),
        d.latitude ?? null,
        d.longitude ?? null,
        d.isDefault ? 1 : 0,
      ]
    );

    return created({ id: res.insertId, ...d }, "Address added");
  } catch (err) {
    console.error("Add address error:", err);
    return serverError("Failed to add address");
  }
}
