import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getOrderStatusLabel,
  resolvePaymentDisplay,
} from "../lib/order-payment-display";

describe("order-payment-display", () => {
  it("maps Confirmed + Razorpay pending accurately", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CONFIRMED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PENDING",
    });
    assert.equal(info.label, "Razorpay Payment Pending");
    assert.equal(info.tone, "pending");
    assert.equal(info.isActionablePending, true);
    assert.equal(info.isRefundRequired, false);
  });

  it("maps Confirmed + Paid accurately", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CONFIRMED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PAID",
      gatewayPaymentStatus: "CAPTURED",
    });
    assert.equal(info.label, "Paid");
    assert.equal(info.tone, "paid");
    assert.equal(info.isActionablePending, false);
  });

  it("maps Cancelled + never completed online payment accurately (NOT Payment Failed)", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PENDING",
      gatewayPaymentStatus: "CREATED",
    });
    assert.equal(info.label, "Not Paid / Payment Not Completed");
    assert.equal(info.tone, "not_paid");
    assert.equal(info.isActionablePending, false);
    assert.equal(info.isRefundRequired, false);
  });

  it("maps Cancelled + failed online payment accurately", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PENDING",
      gatewayPaymentStatus: "FAILED",
    });
    assert.equal(info.label, "Payment Failed");
    assert.equal(info.tone, "failed");
    assert.equal(info.isActionablePending, false);
  });

  it("maps Cancelled + captured payment without refund as Paid – Refund Required", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PAID",
      gatewayPaymentStatus: "CAPTURED",
    });
    assert.equal(info.label, "Paid – Refund Required");
    assert.equal(info.tone, "refund_required");
    assert.equal(info.isRefundRequired, true);
    assert.equal(info.isActionablePending, false);
  });

  it("maps Cancelled + refund initiated as Refund Processing", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "PAID",
      refundStatus: "INITIATED",
    });
    assert.equal(info.label, "Refund Processing");
    assert.equal(info.tone, "refund_processing");
    assert.equal(info.isRefundRequired, false);
  });

  it("maps Cancelled + refund completed as Refunded", () => {
    const info = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "RAZORPAY",
      paymentStatus: "REFUNDED",
      refundStatus: "COMPLETED",
    });
    assert.equal(info.label, "Refunded");
    assert.equal(info.tone, "refunded");
    assert.equal(info.isRefundRequired, false);
  });

  it("maps COD orders cleanly", () => {
    const pendingCod = resolvePaymentDisplay({
      orderStatus: "CONFIRMED",
      paymentMethod: "COD",
      paymentStatus: "PENDING",
    });
    assert.equal(pendingCod.label, "Pay on Delivery");
    assert.equal(pendingCod.tone, "cod");
    assert.equal(pendingCod.isActionablePending, false);

    const deliveredCod = resolvePaymentDisplay({
      orderStatus: "DELIVERED",
      paymentMethod: "COD",
      paymentStatus: "PENDING",
    });
    assert.equal(deliveredCod.label, "Paid (COD)");
    assert.equal(deliveredCod.tone, "paid");

    const cancelledCod = resolvePaymentDisplay({
      orderStatus: "CANCELLED",
      paymentMethod: "COD",
      paymentStatus: "PENDING",
    });
    assert.equal(cancelledCod.label, "Not Paid");
    assert.equal(cancelledCod.tone, "not_paid");
  });

  it("returns clean human-readable order status labels", () => {
    assert.equal(getOrderStatusLabel("PENDING_PAYMENT"), "Payment Pending");
    assert.equal(getOrderStatusLabel("CONFIRMED"), "Confirmed");
    assert.equal(getOrderStatusLabel("DISPATCHED"), "Out for Delivery");
    assert.equal(getOrderStatusLabel("OUT_FOR_DELIVERY"), "Out for Delivery");
    assert.equal(getOrderStatusLabel("CANCELLED"), "Cancelled");
  });
});
