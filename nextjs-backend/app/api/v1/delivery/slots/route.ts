import { NextRequest, NextResponse } from "next/server";
import { serverError } from "@/lib/api-response";
import { query, queryOne } from "@/lib/db";
import {
  DEFAULT_PREP_BUFFER_MINUTES,
  evaluateSlotsForDates,
  getStoreTimeContext,
} from "@/lib/delivery";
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

export async function GET(request: NextRequest) {
  try {
    const requestedDate = request.nextUrl.searchParams.get("date")?.trim();
    const { todayDate, tomorrowDate } = getStoreTimeContext();
    const targetDate =
      requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) && requestedDate >= todayDate
        ? requestedDate
        : undefined;

    const [rows, settingsRow, bookedRows] = await Promise.all([
      query<DeliverySlotRow[]>(
        `SELECT id, slot_name, start_time, end_time, max_capacity, is_active, available_days
         FROM delivery_slots
         WHERE is_active = 1
         ORDER BY start_time ASC, id ASC`
      ),
      queryOne<RowDataPacket & { prep_time_minutes: number }>(
        "SELECT prep_time_minutes FROM delivery_settings ORDER BY id DESC LIMIT 1"
      ),
      query<(RowDataPacket & { slot_base: string; d_date: string; cnt: number })[]>(
        `SELECT SUBSTRING_INDEX(delivery_slot, ' [', 1) AS slot_base,
                DATE_FORMAT(created_at, '%Y-%m-%d') AS d_date,
                COUNT(*) AS cnt
         FROM orders
         WHERE delivery_slot IS NOT NULL
           AND order_status <> 'CANCELLED'
           AND created_at >= DATE_SUB(NOW(), INTERVAL 2 DAY)
         GROUP BY slot_base, d_date`
      ).catch(() => []),
    ]);

    const bookedMap = new Map<string, number>();
    for (const b of bookedRows) {
      bookedMap.set(`${b.slot_base}|${b.d_date}`, Number(b.cnt || 0));
    }

    const bufferMinutes = Number(
      settingsRow?.prep_time_minutes || DEFAULT_PREP_BUFFER_MINUTES
    );

    const evaluated = evaluateSlotsForDates(
      rows.map((s) => ({
        id: Number(s.id),
        slotName: s.slot_name,
        startTime: s.start_time,
        endTime: s.end_time,
        maxCapacity: Number(s.max_capacity),
        isActive: Boolean(s.is_active),
        availableDays: s.available_days,
      })),
      bookedMap,
      targetDate,
      bufferMinutes
    );

    return NextResponse.json(
      {
        success: true,
        message: "Active delivery slots fetched",
        data: evaluated.slots,
        meta: {
          ...evaluated.meta,
          todayDate,
          tomorrowDate,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Delivery slots error:", err);
    return serverError("Failed to fetch delivery slots");
  }
}
