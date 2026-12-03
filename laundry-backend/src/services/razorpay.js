/**
 * Online payments through Razorpay. Without keys, a developer's machine gets a
 * simulated payment and production refuses online payment.
 */
const crypto = require('node:crypto');
const { HttpError } = require('../utils/http');

const keys = () => ({ id: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET });
const isConfigured = () => Boolean(keys().id && keys().secret);

async function createGatewayOrder(amount, receipt) {
  const { id, secret } = keys();
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    // Razorpay counts in paise, and takes the money as soon as it is authorised.
    body: JSON.stringify({ amount: Math.round(amount * 100), currency: 'INR', receipt, payment_capture: 1 }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data?.id) {
    console.error('Razorpay order failed:', data?.error?.description ?? response?.status ?? 'no reply');
    throw new HttpError(502, 'The payment gateway is not responding. Try again.');
  }
  return data.id;
}

/** Whether Razorpay signed this payment for this order. */
function isSigned(orderId, paymentId, signature) {
  if (!paymentId || !signature) return false;
  const expected = Buffer.from(
    crypto.createHmac('sha256', keys().secret).update(`${orderId}|${paymentId}`).digest('hex'),
  );
  const sent = Buffer.from(String(signature));
  return sent.length === expected.length && crypto.timingSafeEqual(sent, expected);
}

module.exports = { isConfigured, createGatewayOrder, isSigned, keyId: () => keys().id };
