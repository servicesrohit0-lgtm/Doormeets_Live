const crypto = require('crypto');

const SUPPORTED_PAYMENT_EVENTS = new Set(['payment.captured', 'order.paid']);

const verifyWebhookSignature = (rawBody, receivedSignature, secret) => {
  if (!Buffer.isBuffer(rawBody) || !receivedSignature || !secret) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const received = String(receivedSignature).trim();
  if (received.length !== expected.length) return false;

  return crypto.timingSafeEqual(Buffer.from(received, 'utf8'), Buffer.from(expected, 'utf8'));
};

const getCapturedPayment = (payload) => {
  if (!payload || !SUPPORTED_PAYMENT_EVENTS.has(payload.event)) return null;

  const payment = payload.payload?.payment?.entity;
  if (!payment?.id || !payment?.order_id) return null;

  // order.paid is emitted after capture. For payment.captured, require the captured snapshot too.
  if (payload.event === 'payment.captured' && payment.status !== 'captured' && payment.captured !== true) {
    return null;
  }

  return payment;
};

module.exports = {
  SUPPORTED_PAYMENT_EVENTS,
  verifyWebhookSignature,
  getCapturedPayment
};
