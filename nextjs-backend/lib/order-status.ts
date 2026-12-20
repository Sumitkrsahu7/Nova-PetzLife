export const CANONICAL_ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PACKED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export const ALLOWED_ORDER_STATUS_INPUTS = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PACKED",
  "DISPATCHED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type CanonicalOrderStatus = (typeof CANONICAL_ORDER_STATUSES)[number];
export type OrderStatusInput = (typeof ALLOWED_ORDER_STATUS_INPUTS)[number];

/**
 * Consolidates legacy DISPATCHED status into canonical OUT_FOR_DELIVERY
 * without mutating historical database rows.
 */
export function normalizeOrderStatus(status: string): string {
  const s = String(status || "").trim().toUpperCase();
  if (s === "DISPATCHED") return "OUT_FOR_DELIVERY";
  return s;
}

/**
 * Returns the exact DB status values to query when filtering Admin orders.
 * Filtering by OUT_FOR_DELIVERY (or legacy DISPATCHED) returns both so
 * historical DISPATCHED orders remain visible and are never lost.
 */
export function expandOrderStatusFilter(status?: string | null): string[] | null {
  if (!status) return null;
  const s = status.trim().toUpperCase();
  if (!s || s === "ALL") return null;
  if (s === "OUT_FOR_DELIVERY" || s === "DISPATCHED") {
    return ["OUT_FOR_DELIVERY", "DISPATCHED"];
  }
  if ((ALLOWED_ORDER_STATUS_INPUTS as readonly string[]).includes(s)) {
    return [s];
  }
  return [];
}

/**
 * Aggregates raw SQL status counts, consolidating DISPATCHED into
 * OUT_FOR_DELIVERY so orders are never counted as two separate stages
 * or double-counted.
 */
export function aggregateOrdersByStatus(
  rows: ReadonlyArray<{ order_status?: unknown; cnt?: unknown }>
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const r of rows) {
    if (!r.order_status) continue;
    const key = normalizeOrderStatus(String(r.order_status));
    result[key] = (result[key] || 0) + Number(r.cnt || 0);
  }
  return result;
}
