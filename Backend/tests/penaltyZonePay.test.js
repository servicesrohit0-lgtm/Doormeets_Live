const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'test_secret';

const { verifyPenaltyPayment, getPenalty } = require('../controllers/paymentControllers/paymentController');
const settings = require('../controllers/adminControllers/settingsController');
const User = require('../models/User');
const Zone = require('../models/Zone');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { body = {}, params = {}, user } = {}) => { const r = res(); await fn({ body, params, query: {}, user }, r); return r; };
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'penalty-zone-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('a paid penalty clears the customer penalty once (a repeated callback changes nothing)', async () => {
  const u = await User.create({ name: 'Pen', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true, wallet: { penalty: 150, penaltyOrder: { orderId: 'order_PEN1', amount: 150 } } });
  const sig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_PEN1|pay_PEN1').digest('hex');
  const body = { razorpay_order_id: 'order_PEN1', razorpay_payment_id: 'pay_PEN1', razorpay_signature: sig };
  const bad = await call(verifyPenaltyPayment, { user: { id: u._id }, body: { ...body, razorpay_signature: 'nope' } });
  assert.strictEqual(bad.statusCode, 400);
  assert.strictEqual((await call(getPenalty, { user: { id: u._id } })).body.penalty, 150);
  const ok = await call(verifyPenaltyPayment, { user: { id: u._id }, body });
  assert.strictEqual(ok.body.success, true);
  assert.strictEqual((await User.findById(u._id)).wallet.penalty, 0);
  await User.updateOne({ _id: u._id }, { $set: { 'wallet.penalty': 40 } }); // a new penalty later
  await call(verifyPenaltyPayment, { user: { id: u._id }, body });
  assert.strictEqual((await User.findById(u._id)).wallet.penalty, 40, 'the same payment cannot clear a later penalty');
});

test('zone-wise COD / online switches save, and at least one must stay on', async () => {
  const z = await Zone.create({ name: 'Indore', coordinates: { type: 'Polygon', coordinates: [[[75, 22], [76, 22], [76, 23], [75, 23], [75, 22]]] } });
  const off = await call(settings.updateZonePayment, { params: { zoneId: z._id }, body: { codEnabled: false } });
  assert.strictEqual(off.body.zone.codEnabled, false);
  assert.strictEqual((await Zone.findById(z._id)).codEnabled, false);
  const both = await call(settings.updateZonePayment, { params: { zoneId: z._id }, body: { onlinePaymentEnabled: false } });
  assert.strictEqual(both.statusCode, 400, 'cannot switch both off');
  const list = await call(settings.listZonePayments, {});
  assert.deepStrictEqual(list.body.zones.map((x) => [x.name, x.codEnabled, x.onlinePaymentEnabled]), [['Indore', false, true]]);
});
