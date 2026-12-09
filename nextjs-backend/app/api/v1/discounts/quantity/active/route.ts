import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface QuantityRuleRow extends RowDataPacket {
  id: number;
  name: string;
  description: string | null;
  min_quantity: number;
  discount_type: string;
  discount_value: string | number;
  min_order_value: string | number | null;
  max_discount_amount: string | number | null;
  eligible_product_ids: string | null;
  eligible_category_slugs: string | null;
  excluded_product_ids: string | null;
  excluded_category_slugs: string | null;
  is_stackable: number;
  is_active: number;
  priority: number;
  start_date: Date | null;
  end_date: Date | null;
}

export async function GET() {
  try {
    const rows = await query<QuantityRuleRow[]>(
      `SELECT *
       FROM quantity_discount_rules
       WHERE is_active = 1
         AND (start_date IS NULL OR start_date <= NOW())
         AND (end_date IS NULL OR end_date >= NOW())
       ORDER BY min_quantity ASC, priority DESC, id ASC`
    );

    const data = rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      description: r.description,
      minQuantity: Number(r.min_quantity),
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      minOrderValue:
        r.min_order_value !== null ? Number(r.min_order_value) : 0,
      maxDiscountAmount:
        r.max_discount_amount !== null ? Number(r.max_discount_amount) : null,
      eligibleProductIds: r.eligible_product_ids
        ? r.eligible_product_ids.split(",").map((s) => Number(s.trim())).filter(Boolean)
        : [],
      eligibleCategorySlugs: r.eligible_category_slugs
        ? r.eligible_category_slugs.split(",").map((s) => s.trim()).filter(Boolean)
        : [],
      excludedProductIds: r.excluded_product_ids
        ? r.excluded_product_ids.split(",").map((s) => Number(s.trim())).filter(Boolean)
        : [],
      excludedCategorySlugs: r.excluded_category_slugs
        ? r.excluded_category_slugs.split(",").map((s) => s.trim()).filter(Boolean)
        : [],
      isStackable: Boolean(r.is_stackable),
      isActive: Boolean(r.is_active),
      priority: Number(r.priority || 0),
      startDate: r.start_date,
      endDate: r.end_date,
    }));

    return ok(data, "Active quantity discount rules fetched");
  } catch (err) {
    console.error("Quantity discounts error:", err);
    return serverError("Failed to fetch quantity discount rules");
  }
}
