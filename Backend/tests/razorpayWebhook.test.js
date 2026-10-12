const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const {
  verifyWebhookSignature,
  getCapturedPayment
} = require('../utils/razorpayWebhook');

test('Razorpay webhook signature is checked against the exact raw body', () => {
  const secret = 'webhook-test-secret';
  const rawBody = Buffer.from('{"event":"payment.captured","value":1}');
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyWebhookSignature(rawBody, signature, secret), true);
  assert.equal(verifyWebhookSignature(Buffer.from('{"event":"payment.captured", "value":1}'), signature, secret), false);
  assert.equal(verifyWebhookSignature(rawBody, 'invalid', secret), false);
});

test('captured payment is extracted from payment.captured', () => {
  const payment = getCapturedPayment({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_test123',
          order_id: 'order_test123',
          status: 'captured',
          captured: true
        }
      }
    }
  });

  assert.equal(payment.id, 'pay_test123');
  assert.equal(payment.order_id, 'order_test123');
});

test('unsupported and non-captured payment payloads are not settled', () => {
  assert.equal(getCapturedPayment({ event: 'payment.failed', payload: {} }), null);
  assert.equal(getCapturedPayment({
    event: 'payment.captured',
    payload: {
      payment: { entity: { id: 'pay_1', order_id: 'order_1', status: 'authorized', captured: false } }
    }
  }), null);
});

test('order.paid payment payload is accepted', () => {
  const payment = getCapturedPayment({
    event: 'order.paid',
    payload: {
      payment: { entity: { id: 'pay_2', order_id: 'order_2', status: 'captured' } },
      order: { entity: { id: 'order_2', status: 'paid' } }
    }
  });

  assert.equal(payment.id, 'pay_2');
});
