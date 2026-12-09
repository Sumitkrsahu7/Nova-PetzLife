import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface DeliverySlotRow extends RowDataPacket {
  id: number;
  slot_name: string;
  start_time: string;
  end_time: string;
  max_capacity: number;
  is_active: number;
  available_days: string | null;
}

export async function GET() {
  try {
    const rows = await query<DeliverySlotRow[]>(
      `SELECT id, slot_name, start_time, end_time, max_capacity, is_active, available_days
       FROM delivery_slots
       WHERE is_active = 1
       ORDER BY start_time ASC, id ASC`
    );

    const data = rows.map((s) => ({
      id: Number(s.id),
      slotName: s.slot_name,
      startTime: s.start_time,
      endTime: s.end_time,
      maxCapacity: Number(s.max_capacity),
      isActive: Boolean(s.is_active),
      availableDays: s.available_days,
    }));

    return ok(data, "Active delivery slots fetched");
  } catch (err) {
    console.error("Delivery slots error:", err);
    return serverError("Failed to fetch delivery slots");
  }
}
