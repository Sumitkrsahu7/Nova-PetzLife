import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const slotSchema = z.object({
  slotName: z.string().min(1).max(100),
  startTime: z.string().min(4),
  endTime: z.string().min(4),
  maxOrders: z.coerce.number().int().min(1).optional(),
  maxCapacity: z.coerce.number().int().min(1).optional(),
  isActive: z.boolean().optional().default(true),
  availableDays: z.string().max(100).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM delivery_slots ORDER BY start_time ASC, id ASC"
    );
    return ok(
      rows.map((s) => ({
        id: Number(s.id),
        slotName: s.slot_name,
        startTime: s.start_time,
        endTime: s.end_time,
        maxOrders: Number(s.max_capacity),
        maxCapacity: Number(s.max_capacity),
        cutoffMinutes: 30,
        isActive: Boolean(s.is_active),
        availableDays: s.available_days,
      })),
      "Delivery slots fetched"
    );
  } catch (err) {
    console.error("Admin delivery slots GET error:", err);
    return serverError("Failed to fetch delivery slots");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = slotSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid delivery slot payload");

  const d = parsed.data;
  const cap = d.maxOrders || d.maxCapacity || 25;
  try {
    const res = await execute(
      `INSERT INTO delivery_slots (slot_name, start_time, end_time, max_capacity, is_active, available_days, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [
        d.slotName.trim(),
        d.startTime,
        d.endTime,
        cap,
        d.isActive ? 1 : 0,
        d.availableDays || "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
      ]
    );
    return created({ id: res.insertId, ...d, maxOrders: cap }, "Delivery slot created");
  } catch (err) {
    console.error("Admin delivery slots POST error:", err);
    return serverError("Failed to create delivery slot");
  }
}
