import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateOrdersByStatus,
  CANONICAL_ORDER_STATUSES,
  expandOrderStatusFilter,
  normalizeOrderStatus,
} from "../lib/order-status";

test("CANONICAL_ORDER_STATUSES excludes DISPATCHED and retains OUT_FOR_DELIVERY", () => {
  assert.equal(CANONICAL_ORDER_STATUSES.includes("OUT_FOR_DELIVERY"), true);
  assert.equal(
    (CANONICAL_ORDER_STATUSES as readonly string[]).includes("DISPATCHED"),
    false
  );
});

test("normalizeOrderStatus maps DISPATCHED to OUT_FOR_DELIVERY and preserves other statuses", () => {
  assert.equal(normalizeOrderStatus("DISPATCHED"), "OUT_FOR_DELIVERY");
  assert.equal(normalizeOrderStatus("dispatched"), "OUT_FOR_DELIVERY");
  assert.equal(normalizeOrderStatus("  Dispatched  "), "OUT_FOR_DELIVERY");
  assert.equal(normalizeOrderStatus("OUT_FOR_DELIVERY"), "OUT_FOR_DELIVERY");
  assert.equal(normalizeOrderStatus("CONFIRMED"), "CONFIRMED");
  assert.equal(normalizeOrderStatus("PACKED"), "PACKED");
  assert.equal(normalizeOrderStatus("DELIVERED"), "DELIVERED");
  assert.equal(normalizeOrderStatus("CANCELLED"), "CANCELLED");
  assert.equal(normalizeOrderStatus("PENDING_PAYMENT"), "PENDING_PAYMENT");
});

test("expandOrderStatusFilter returns both OUT_FOR_DELIVERY and DISPATCHED without duplicates", () => {
  assert.equal(expandOrderStatusFilter(undefined), null);
  assert.equal(expandOrderStatusFilter(""), null);
  assert.equal(expandOrderStatusFilter("ALL"), null);
  assert.equal(expandOrderStatusFilter("all"), null);

  assert.deepEqual(expandOrderStatusFilter("OUT_FOR_DELIVERY"), [
    "OUT_FOR_DELIVERY",
    "DISPATCHED",
  ]);
  assert.deepEqual(expandOrderStatusFilter("DISPATCHED"), [
    "OUT_FOR_DELIVERY",
    "DISPATCHED",
  ]);
  assert.deepEqual(expandOrderStatusFilter("CONFIRMED"), ["CONFIRMED"]);
  assert.deepEqual(expandOrderStatusFilter("PACKED"), ["PACKED"]);
  assert.deepEqual(expandOrderStatusFilter("DELIVERED"), ["DELIVERED"]);
  assert.deepEqual(expandOrderStatusFilter("CANCELLED"), ["CANCELLED"]);
  assert.deepEqual(expandOrderStatusFilter("INVALID_STATUS"), []);
  assert.deepEqual(expandOrderStatusFilter("' OR 1=1 --"), []);
});

test("aggregateOrdersByStatus consolidates DISPATCHED into OUT_FOR_DELIVERY with zero double-counting", () => {
  const rawRows = [
    { order_status: "CONFIRMED", cnt: 3 },
    { order_status: "PACKED", cnt: 2 },
    { order_status: "DISPATCHED", cnt: 4 },
    { order_status: "OUT_FOR_DELIVERY", cnt: 5 },
    { order_status: "DELIVERED", cnt: 10 },
    { order_status: "CANCELLED", cnt: 1 },
  ];
  const agg = aggregateOrdersByStatus(rawRows);
  assert.equal(agg.DISPATCHED, undefined);
  assert.equal(agg.OUT_FOR_DELIVERY, 9);
  assert.equal(agg.CONFIRMED, 3);
  assert.equal(agg.PACKED, 2);
  assert.equal(agg.DELIVERED, 10);
  assert.equal(agg.CANCELLED, 1);
  const sum = Object.values(agg).reduce((a, b) => a + b, 0);
  assert.equal(sum, 25);
});
