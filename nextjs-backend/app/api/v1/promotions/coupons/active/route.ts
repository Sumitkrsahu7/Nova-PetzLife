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
  category_id: number | null;
  category_name: string | null;
  first_order_only: number | null;
  usage_limit: number | null;
  usage_count: number;
  start_date: Date | null;
  end_date: Date | null;
  is_active: number;
}

export async function GET() {
  try {
    const rows = await query<CouponRow[]>(
      `SELECT cp.id, cp.code, cp.description, cp.discount_type, cp.discount_value,
              cp.min_order_value, cp.max_discount_amount, cp.category_id, c.name AS category_name,
              cp.first_order_only, cp.usage_limit, cp.usage_count,
              cp.start_date, cp.end_date, cp.is_active
       FROM coupons cp
       LEFT JOIN categories c ON c.id = cp.category_id
       WHERE cp.is_active = 1
         AND (cp.start_date IS NULL OR cp.start_date <= NOW())
         AND (cp.end_date IS NULL OR cp.end_date >= NOW())
         AND (cp.usage_limit IS NULL OR cp.usage_count < cp.usage_limit)
       ORDER BY cp.id DESC`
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
      categoryId: c.category_id !== null && c.category_id !== undefined ? Number(c.category_id) : null,
      categoryName: c.category_name || null,
      firstOrderOnly: Boolean(c.first_order_only),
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
