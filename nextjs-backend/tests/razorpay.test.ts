import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from "../lib/razorpay";

test("verifyRazorpayPaymentSignature validates valid HMAC-SHA256 and rejects tampered signatures", () => {
  const secret = "test_razorpay_secret_key_123456";
  const orderId = "order_Test123";
  const paymentId = "pay_Test456";
  const validSig = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(
    verifyRazorpayPaymentSignature(orderId, paymentId, validSig, secret),
    true
  );
  assert.equal(
    verifyRazorpayPaymentSignature(orderId, "pay_Tampered", validSig, secret),
    false
  );
  assert.equal(
    verifyRazorpayPaymentSignature(orderId, paymentId, "deadbeef", secret),
    false
  );
  assert.equal(
    verifyRazorpayPaymentSignature(orderId, paymentId, validSig, ""),
    false
  );
});

test("verifyRazorpayWebhookSignature validates raw payload HMAC-SHA256 and rejects missing/bad headers", () => {
  const webhookSecret = "whsec_test_secret_999";
  const body = JSON.stringify({ event: "payment.captured" });
  const sig = crypto
    .createHmac("sha256", webhookSecret)
    .update(body)
    .digest("hex");

  assert.equal(verifyRazorpayWebhookSignature(body, sig, webhookSecret), true);
  assert.equal(
    verifyRazorpayWebhookSignature(body + " ", sig, webhookSecret),
    false
  );
  assert.equal(
    verifyRazorpayWebhookSignature(body, undefined, webhookSecret),
    false
  );
});
