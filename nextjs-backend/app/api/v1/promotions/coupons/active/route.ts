import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface CouponRow extends RowDataPacket {
  id: number;
  code: string;
  description: string | null;
  discount_type: string;
  discount_value: string | number;
  min_order_value: string | number | null;
  max_discount_amount: string | number | null;
  usage_limit: number | null;
  usage_count: number;
  start_date: Date | null;
  end_date: Date | null;
  is_active: number;
}

export async function GET() {
  try {
    const rows = await query<CouponRow[]>(
      `SELECT id, code, description, discount_type, discount_value,
              min_order_value, max_discount_amount, usage_limit, usage_count,
              start_date, end_date, is_active
       FROM coupons
       WHERE is_active = 1
         AND (start_date IS NULL OR start_date <= NOW())
         AND (end_date IS NULL OR end_date >= NOW())
         AND (usage_limit IS NULL OR usage_count < usage_limit)
       ORDER BY id DESC`
    );

    const data = rows.map((c) => ({
      id: Number(c.id),
      code: c.code,
      description: c.description,
      discountType: c.discount_type,
      discountValue: Number(c.discount_value),
      minOrderValue:
        c.min_order_value !== null ? Number(c.min_order_value) : 0,
      maxDiscountAmount:
        c.max_discount_amount !== null ? Number(c.max_discount_amount) : null,
      startDate: c.start_date,
      endDate: c.end_date,
      isActive: Boolean(c.is_active),
    }));

    return ok(data, "Active coupons fetched");
  } catch (err) {
    console.error("Active coupons error:", err);
    return serverError("Failed to fetch active coupons");
  }
}
