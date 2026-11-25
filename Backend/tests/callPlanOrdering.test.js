const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/** Call Plan list: not-yet-called rows (pending, then skipped) first, already-called (done) last. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';

let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'call-plan-order-test' });
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const User = require('../models/User');
const CallPlan = require('../models/CallPlan');
const { listPlan } = require('../controllers/adminControllers/callPlanController');

const call = async (req) => {
  let out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await listPlan(req, res);
  return out;
};
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const dayKey = new Date().toISOString().slice(0, 10);
const planned = async (name, status) => {
  const u = await User.create({ name, phone: ph() });
  await CallPlan.create({ subjectType: 'user', subjectId: u._id, dayKey, callDate: new Date(), status });
  return u;
};

test('pending/skipped rows sort before done rows, regardless of creation order', async () => {
  await planned('Done1', 'done');
  await planned('Pending1', 'pending');
  await planned('Skipped1', 'skipped');
  await planned('Done2', 'done');
  await planned('Pending2', 'pending');

  const { body } = await call({ query: { date: dayKey, type: 'user' }, user: { role: 'super_admin' } });
  const statuses = body.data.map((r) => r.status);
  const firstDoneIndex = statuses.indexOf('done');
  const lastNotDoneIndex = statuses.map((s, i) => (s !== 'done' ? i : -1)).filter((i) => i >= 0).pop();
  assert.ok(firstDoneIndex > lastNotDoneIndex, `every 'done' row must come after every not-done row: ${statuses.join(',')}`);
  assert.deepStrictEqual(statuses.slice(-2), ['done', 'done'], 'both done rows end up at the bottom');
});
