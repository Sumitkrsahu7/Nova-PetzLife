import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateDeliveryEligibility,
  haversineDistanceKm,
} from "../lib/delivery";

test("haversineDistanceKm computes accurate distance", () => {
  // Same point = 0 km
  assert.equal(haversineDistanceKm(8.5241, 76.9366, 8.5241, 76.9366), 0);
  // Approx 5 km north in Trivandrum
  const d = haversineDistanceKm(8.5241, 76.9366, 8.5691, 76.9366);
  assert.ok(d > 4.5 && d < 5.5, `Expected ~5km, got ${d}`);
});

test("evaluateDeliveryEligibility enforces radius, min order, and free threshold", () => {
  const settings = {
    deliveryCharge: 49,
    freeDeliveryThreshold: 500,
    minOrderValue: 199,
    prepTimeMinutes: 45,
    isDeliveryEnabled: true,
  };

  const outOfRadius = evaluateDeliveryEligibility(25, 20, 600, settings);
  assert.equal(outOfRadius.eligible, false);

  const belowMin = evaluateDeliveryEligibility(5, 20, 100, settings);
  assert.equal(belowMin.eligible, false);

  const paid = evaluateDeliveryEligibility(5, 20, 300, settings);
  assert.equal(paid.eligible, true);
  assert.equal(paid.deliveryCharge, 49);

  const free = evaluateDeliveryEligibility(5, 20, 600, settings);
  assert.equal(free.eligible, true);
  assert.equal(free.deliveryCharge, 0);
});
