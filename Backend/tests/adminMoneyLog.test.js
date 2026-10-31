const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Money actions in the admin activity log, end to end: a real HTTP request goes through the real
 * activity logger and the real handler, and the log row must say whose money it was, how much, and
 * the balance before and after — not just "Process · Vendor Wallets".
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-money-log';
const { generateAccessToken } = require('../utils/tokenService');
const { activityLogger } = require('../utils/adminAccess/activityLog');
const { adjustVendorWallet } = require('../controllers/adminControllers/adminVendorController');
const settlementController = require('../controllers/adminControllers/settlementController');
const Admin = require('../models/Admin');
const Vendor = require('../models/Vendor');
const Withdrawal = require('../models/Withdrawal');
const AdminActivity = require('../models/AdminActivity');
require('../models/Worker');

let mongod;
let app;
let admin;
let token;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'admin-money-log-test' });
  app = express();
  app.use(express.json());
  app.use(activityLogger);
  // stands in for authenticate(): the handlers read req.user
  app.use((req, res, next) => { req.user = { id: String(admin._id), _id: admin._id, role: 'ZONE_ADMIN' }; req.admin = req.user; req.zoneScope = { isSuperAdmin: true, zoneIds: [] }; next(); });
  app.post('/api/admin/vendors/:id/wallet/adjust', adjustVendorWallet);
  app.post('/api/admin/settlements/withdrawals/:withdrawalId/reject', settlementController.rejectWithdrawal);
});
test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});
test.beforeEach(async () => {
  await Promise.all([Admin.deleteMany({}), Vendor.deleteMany({}), Withdrawal.deleteMany({}), AdminActivity.deleteMany({})]);
  admin = await Admin.create({ name: 'harsh', email: `harsh${Date.now()}@x.test`, password: 'Passw0rd!x', role: 'ZONE_ADMIN' });
  token = generateAccessToken({ userId: String(admin._id), role: 'ADMIN' });
});

// the log row is written when the response finishes
const logRow = async (path) => {
  for (let i = 0; i < 40; i++) {
    const row = await AdminActivity.findOne({ path }).lean();
    if (row) return row;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
};
const detail = (row, label) => row.money.details.find((d) => d.label === label)?.value;

test('a wallet credit is logged with the vendor, the amount, and the balance before and after', async () => {
  const vendor = await Vendor.create({ name: 'Ramesh', businessName: 'Ramesh Painters', phone: `9${Date.now()}`.slice(0, 10), wallet: { earnings: 1000, dues: 200 } });
  const path = `/api/admin/vendors/${vendor._id}/wallet/adjust`;
  const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send({ amount: 500, type: 'credit', target: 'balance', reason: 'Diwali bonus' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));

  const row = await logRow(path);
  assert.ok(row, 'a log row was written');
  assert.strictEqual(row.outcome, 'done');
  assert.strictEqual(row.adminName, 'harsh');
  assert.strictEqual(row.money.party, 'Ramesh Painters');
  assert.strictEqual(row.money.amount, 500);
  assert.match(row.summary, /^Wallet credited \(balance\) · ₹500 · Ramesh Painters$/);
  assert.strictEqual(detail(row, 'Reason'), 'Diwali bonus');
  assert.strictEqual(detail(row, 'Wallet balance before'), 1000, 'balance = earnings + incentives');
  const w = (await Vendor.findById(vendor._id).lean()).wallet;
  assert.strictEqual(w.earnings + w.incentives, 1500, 'the handler really credited ₹500');
  assert.strictEqual(detail(row, 'Wallet balance after'), 1500, 'the balance after is read once the handler finished');
  assert.strictEqual(detail(row, 'Dues before'), 200);
});

test('a refused wallet change is logged as failed, with no "after" balance', async () => {
  const vendor = await Vendor.create({ name: 'Suresh', phone: `8${Date.now()}`.slice(0, 10), wallet: { earnings: 300 } });
  const path = `/api/admin/vendors/${vendor._id}/wallet/adjust`;
  const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send({ amount: -5, type: 'credit' });
  assert.strictEqual(res.status, 400);
  const row = await logRow(path);
  assert.strictEqual(row.outcome, 'failed');
  assert.strictEqual(row.money.party, 'Suresh');
  assert.strictEqual(detail(row, 'Wallet balance after'), undefined);
});

test('rejecting a withdrawal is logged with the vendor and the amount, although the request body has neither', async () => {
  const vendor = await Vendor.create({ name: 'Mahesh', businessName: 'Mahesh Electric', phone: `7${Date.now()}`.slice(0, 10) });
  const w = await Withdrawal.create({ vendorId: vendor._id, userType: 'vendor', amount: 2500, netAmount: 2475, tdsAmount: 25, status: 'pending' });
  const path = `/api/admin/settlements/withdrawals/${w._id}/reject`;
  const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send({ reason: 'Bank details wrong' });
  assert.ok(res.status < 500, JSON.stringify(res.body));
  const row = await logRow(path);
  assert.strictEqual(row.money.party, 'Mahesh Electric');
  assert.strictEqual(row.money.amount, 2500);
  assert.strictEqual(detail(row, 'Net amount paid'), 2475);
  assert.strictEqual(detail(row, 'Status before'), 'pending');
  assert.match(row.summary, /^Withdrawal rejected · ₹2,500 · Mahesh Electric$/);
});
