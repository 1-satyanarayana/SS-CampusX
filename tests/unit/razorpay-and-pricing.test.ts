import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { env } from '../../backend/src/config/env.js';
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../../backend/src/config/razorpay.js';
import { calculateUpgradeAmountPaise } from '../../backend/src/payments/payments.routes.js';

describe('Razorpay Pricing & Cryptographic Verification', () => {
  it('calculates upgrade pricing dynamically using Super Host rates', () => {
    // Default rate: 500 slots * 6 months * 1200 paise = 3,600,000 paise (Rs 36,000)
    expect(calculateUpgradeAmountPaise(500, 6)).toBe(3_600_000);
    // Custom Super Host rate: 37 students * 2 months * 2000 paise (Rs 20) + 2 months * 100000 paise (Rs 1000/mo)
    expect(calculateUpgradeAmountPaise(37, 2, 2000, 100_000)).toBe(348_000);
    // 0 slots extension with default fallback = 3 months * 49900 paise
    expect(calculateUpgradeAmountPaise(0, 3)).toBe(149_700);
  });

  it('verifies valid Razorpay payment signature and rejects tampered payloads', () => {
    env.RAZORPAY_KEY_SECRET = 'test_secret_key_12345';
    const orderId = 'order_Test123';
    const paymentId = 'pay_Test456';
    const validSig = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      })
    ).toBe(true);

    expect(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: 'order_Tampered',
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      })
    ).toBe(false);

    expect(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: 'short',
      })
    ).toBe(false);
  });

  it('verifies Razorpay webhook HMAC-SHA256 signature on raw body', () => {
    env.RAZORPAY_WEBHOOK_SECRET = 'webhook_secret_xyz';
    const rawBody = Buffer.from(JSON.stringify({ event: 'payment.captured', id: 'evt_1' }));
    const validSig = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    expect(verifyRazorpayWebhookSignature(rawBody, validSig)).toBe(true);
    expect(verifyRazorpayWebhookSignature(rawBody, '0'.repeat(64))).toBe(false);
  });
});
