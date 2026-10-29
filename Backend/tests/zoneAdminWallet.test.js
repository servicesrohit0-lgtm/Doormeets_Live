const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Zone admin wallets, end to end (real login middleware, real access guard, real route files mounted
 * as in server.js, in-memory MongoDB only):
 *  - the "Wallet adjustments" choice gives the real rights: customer wallet, vendor wallet, or both
 *  - each change up to the role's limit is done at once, above it goes for approval
 *  - a record of another zone cannot be opened or have its money changed by typing its id
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-zone-wallet';
const { generateAccessToken } = require('../utils/tokenService');
const { adminAccessGuard, invalidateRoleCache } = require('../utils/adminAccess/guard');
const { activityLogger } = require('../utils/adminAccess/activityLog');
const { sanitizePermissions, applyRoleToAdmin } = require('../utils/adminAccess/roleService');
const Admin = require('../models/Admin');
const Role = require('../models/Role');
const Zone = require('../models/Zone');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Worker = require('../models/Worker');
const Withdrawal = require('../models/Withdrawal');
const Transaction = require('../models/Transaction');
const ApprovalRequest = require('../models/ApprovalRequest');
const ShopOwner = require('../models/ShopOwner');
require('../models/SubCategory');
require('../models/Category');

let mongod;
let app;
const W = {};
const square = (lng, lat) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.2, lat], [lng + 0.2, lat + 0.2], [lng, lat + 0.2], [lng, lat]]] });

const makeAdmin = async (name, pages, extra = {}) => {
  const role = await Role.create({
    name, code: name.toUpperCase().replace(/\W+/g, '_'), zoneScope: 'assigned', zones: [W.indore._id],
    approvalEnabled: true, financialLimit: 5000, approvalActions: ['wallet'], ...extra,
    permissions: sanitizePermissions(pages)
  });
  const a = applyRoleToAdmin(new Admin({ name, email: `${role.code.toLowerCase()}@x.test`, password: 'Passw0rd!x', role: 'ZONE_ADMIN' }), role);
  a.assignedZones = [W.indore._id];
  await a.save();
  return generateAccessToken({ userId: String(a._id), role: 'ADMIN' });
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'zone-admin-wallet-test' });
  app = express();
  app.use(express.json());
  app.use(activityLogger);
  app.use(adminAccessGuard);
  app.use('/api/admin', require('../routes/admin-routes/userManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/vendorManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/workerManagement.routes'));
  app.use('/api/admin/shop-owners', require('../routes/admin-routes/shopManagement.routes'));
  app.use('/api/admin/settlements', require('../routes/admin-routes/settlementManagement.routes'));

  W.indore = await Zone.create({ name: 'Indore', coordinates: square(75.7, 22.6) });
  W.dewas = await Zone.create({ name: 'Dewas', coordinates: square(76.0, 22.9) });
  const vendor = (tag, zone, city, phone) => Vendor.create({
    name: `Vendor ${tag}`, businessName: `Vendor Business ${tag}`, phone, email: `v${tag}@x.test`, approvalStatus: 'approved', isActive: true,
    zoneId: zone._id, zoneIds: [zone._id], address: { city, fullAddress: `${city} road` }, wallet: { earnings: 10000 }
  });
  W.vIND = await vendor('IND', W.indore, 'Indore', '9000000001');
  W.vDWS = await vendor('DWS', W.dewas, 'Dewas', '9000000002');
  W.uIND = await User.create({ name: 'Customer IND', phone: '8000000001', isActive: true, wallet: { balance: 100 }, addresses: [{ city: 'Indore', addressLine1: 'x' }] });
  W.uDWS = await User.create({ name: 'Customer DWS', phone: '8000000002', isActive: true, wallet: { balance: 100 }, addresses: [{ city: 'Dewas', addressLine1: 'y' }] });
  W.wDWS = (await Worker.collection.insertOne({ name: 'Worker DWS', phone: '7000000002', vendorId: W.vDWS._id, zoneId: W.dewas._id, zoneIds: [W.dewas._id], approvalStatus: 'approved', isActive: true, createdAt: new Date() })).insertedId;
  W.wIND = (await Worker.collection.insertOne({ name: 'Worker IND', phone: '7000000001', vendorId: W.vIND._id, zoneId: W.indore._id, zoneIds: [W.indore._id], approvalStatus: 'approved', isActive: true, createdAt: new Date() })).insertedId;
  W.sDWS = (await ShopOwner.collection.insertOne({ name: 'Shop DWS', phone: '6000000002', zoneId: W.dewas._id, wallet: { balance: 50 }, createdAt: new Date() })).insertedId;
  W.wdDWS = await Withdrawal.create({ vendorId: W.vDWS._id, userType: 'vendor', zoneId: W.dewas._id, amount: 4444, netAmount: 4400, status: 'pending' });

  const users = { page: 'users_all', actions: ['view'] };
  const vendorsWallets = { page: 'vendors_wallets', actions: ['view'] };
  const vendorsAll = { page: 'vendors_all', actions: ['view'] };
  // the Gondia case: Wallet adjustments ticked, both wallets picked in step 5
  W.both = await makeAdmin('Both Wallets', [{ ...users, actions: ['view', 'process'] }, { ...vendorsWallets, actions: ['view', 'process'] }, vendorsAll,
    { page: 'workers_all', actions: ['view'] }, { page: 'shop_owners_all', actions: ['view', 'process'] }, { page: 'settlements_withdrawals', actions: ['view', 'process'] }, { page: 'settlements_dues', actions: ['view', 'process'] }]);
  W.customerOnly = await makeAdmin('Customer Only', [{ ...users, actions: ['view', 'process'] }, vendorsWallets, vendorsAll]);
  W.viewOnly = await makeAdmin('View Only', [users, vendorsWallets, vendorsAll]); // what Gondia had: wallet ticked in step 5, no wallet right
  const boss = await Admin.create({ name: 'Boss', email: 'boss@x.test', password: 'Passw0rd!x', role: 'SUPER_ADMIN' });
  W.boss = generateAccessToken({ userId: String(boss._id), role: 'ADMIN' });
  invalidateRoleCache();
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

const post = (token, url, body) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
const get = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
const balance = async (id) => (await User.findById(id).lean()).wallet.balance;
const vendorBalance = async (id) => { const w = (await Vendor.findById(id).lean()).wallet; return (w.earnings || 0) + (w.incentives || 0); };

test('customer wallet: credit within the limit is done at once and written to the ledger', async () => {
  const res = await post(W.both, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 1000, reason: 'Refund for failed payment' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(await balance(W.uIND._id), 1100);
  const row = await Transaction.findOne({ userId: W.uIND._id, 'metadata.type': 'admin_wallet_adjustment' }).lean();
  assert.ok(row && row.amount === 1000 && row.balanceBefore === 100 && row.balanceAfter === 1100, JSON.stringify(row));
});

test('customer wallet: above what is left of ₹5000 asks first, then goes for approval in full; the balance does not change', async () => {
  const ask = await post(W.both, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 6000, reason: 'Goodwill' });
  assert.strictEqual(ask.status, 409, JSON.stringify(ask.body));
  assert.strictEqual(ask.body.limitReached, true);
  assert.strictEqual(ask.body.left, 4000);
  assert.strictEqual(await ApprovalRequest.countDocuments({}), 0, 'nothing is sent before the admin says yes');
  const res = await request(app).post(`/api/admin/users/${W.uIND._id}/wallet/adjust`).set('Authorization', `Bearer ${W.both}`).set('x-confirm-approval', '1')
    .send({ type: 'credit', amount: 6000, reason: 'Goodwill' });
  assert.strictEqual(res.status, 202, JSON.stringify(res.body));
  assert.strictEqual(res.body.pendingApproval, true);
  assert.strictEqual(await balance(W.uIND._id), 1100);
  assert.ok(await ApprovalRequest.exists({ path: `/api/admin/users/${W.uIND._id}/wallet/adjust` }));
});

test('customer wallet: cannot debit more than the balance', async () => {
  const res = await post(W.both, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'debit', amount: 2000, reason: 'x' });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(await balance(W.uIND._id), 1100);
});

test('customer wallet: a customer of another zone is refused', async () => {
  const res = await post(W.both, `/api/admin/users/${W.uDWS._id}/wallet/adjust`, { type: 'credit', amount: 10, reason: 'x' });
  assert.strictEqual(res.status, 403);
  assert.strictEqual(await balance(W.uDWS._id), 100);
});

test('customer wallet: changing the balance through Edit User is refused for a zone admin', async () => {
  const res = await request(app).put(`/api/admin/users/${W.uIND._id}`).set('Authorization', `Bearer ${W.both}`).send({ walletBalance: 99999 });
  assert.strictEqual(res.status, 403, 'needs the edit right anyway, and the wallet goes through Adjust wallet');
  assert.strictEqual(await balance(W.uIND._id), 1100);
});

test('vendor wallet: credit within the limit works for the "both" admin', async () => {
  const before = await vendorBalance(W.vIND._id);
  const res = await post(W.both, `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, { type: 'credit', amount: 500, target: 'balance', reason: 'Bonus' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(await vendorBalance(W.vIND._id), before + 500);
});

test('vendor wallet: another zone\'s vendor is refused (wallet, details, dues, withdrawal)', async () => {
  const before = await vendorBalance(W.vDWS._id);
  const adj = await post(W.both, `/api/admin/vendors/${W.vDWS._id}/wallet/adjust`, { type: 'credit', amount: 500, target: 'balance', reason: 'x' });
  assert.strictEqual(adj.status, 403, JSON.stringify(adj.body));
  assert.strictEqual(await vendorBalance(W.vDWS._id), before);
  assert.strictEqual((await get(W.both, `/api/admin/vendors/${W.vDWS._id}`)).status, 403, 'vendor details');
  assert.strictEqual((await post(W.both, `/api/admin/settlements/vendors/${W.vDWS._id}/clear-due`, { amount: 10 })).status, 403, 'clear due');
  assert.strictEqual((await post(W.both, `/api/admin/settlements/withdrawals/${W.wdDWS._id}/approve`, {})).status, 403, 'withdrawal approve');
  assert.strictEqual((await Withdrawal.findById(W.wdDWS._id).lean()).status, 'pending');
  assert.strictEqual((await get(W.both, `/api/admin/vendors/${W.vIND._id}`)).status, 200, 'own vendor still opens');
});

test('worker and shop owner of another zone are refused by id', async () => {
  assert.strictEqual((await get(W.both, `/api/admin/workers/${W.wDWS}`)).status, 403, 'worker details');
  assert.strictEqual((await get(W.both, `/api/admin/workers/${W.wIND}`)).status, 200, 'own worker opens');
  const shop = await post(W.both, `/api/admin/shop-owners/${W.sDWS}/wallet-adjust`, { type: 'credit', amount: 10, description: 'x' });
  assert.strictEqual(shop.status, 403, JSON.stringify(shop.body));
});

test('customer-only admin: adjusts customers, not vendors', async () => {
  assert.strictEqual((await post(W.customerOnly, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 5, reason: 'x' })).status, 200);
  assert.strictEqual((await post(W.customerOnly, `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, { type: 'credit', amount: 5, reason: 'x' })).status, 403);
});

test('view-only admin (wallet ticked for approval but no wallet right): cannot adjust either wallet', async () => {
  assert.strictEqual((await post(W.viewOnly, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 5, reason: 'x' })).status, 403);
  assert.strictEqual((await post(W.viewOnly, `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, { type: 'credit', amount: 5, reason: 'x' })).status, 403);
});

test('Super Admin is not limited', async () => {
  const res = await post(W.boss, `/api/admin/users/${W.uDWS._id}/wallet/adjust`, { type: 'credit', amount: 9000, reason: 'Boss' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(await balance(W.uDWS._id), 9100);
  assert.strictEqual((await get(W.boss, `/api/admin/vendors/${W.vDWS._id}`)).status, 200);
});

// ── wallet limit is a total (overall / per day / per month) ──
const AdminWalletUsage = require('../models/AdminWalletUsage');
const adminIdOf = (token) => require('jsonwebtoken').verify(token, process.env.JWT_SECRET).userId;
const send = (token, url, body, confirm) => {
  const r = request(app).post(url).set('Authorization', `Bearer ${token}`);
  if (confirm) r.set('x-confirm-approval', '1');
  return r.send(body);
};

test('overall limit ₹1000: ₹890 customer + ₹200 vendor -> the ₹200 asks for approval, nothing is added', async () => {
  const token = await makeAdmin('Harsh Overall', [{ page: 'users_all', actions: ['view', 'process'] }, { page: 'vendors_wallets', actions: ['view', 'process'] }], { financialLimit: 1000, walletLimitPeriod: 'overall' });
  invalidateRoleCache();
  const custBefore = await balance(W.uIND._id);
  const r1 = await send(token, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 890, reason: 'x' });
  assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
  assert.strictEqual(await balance(W.uIND._id), custBefore + 890);

  const vendBefore = await vendorBalance(W.vIND._id);
  const r2 = await send(token, `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, { type: 'credit', amount: 200, target: 'balance', reason: 'x' });
  assert.strictEqual(r2.status, 409, JSON.stringify(r2.body));
  assert.deepStrictEqual([r2.body.limit, r2.body.used, r2.body.left, r2.body.period], [1000, 890, 110, 'overall']);
  assert.strictEqual(r2.body.resetsAt, null, 'overall never fills up again');
  assert.strictEqual(await vendorBalance(W.vIND._id), vendBefore);

  const r3 = await send(token, `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, { type: 'credit', amount: 200, target: 'balance', reason: 'x' }, true);
  assert.strictEqual(r3.status, 202, 'yes in the pop-up: the full ₹200 goes for approval');
  assert.strictEqual(await vendorBalance(W.vIND._id), vendBefore, 'not added until approved');
  const reqRow = await ApprovalRequest.findOne({ path: `/api/admin/vendors/${W.vIND._id}/wallet/adjust`, amount: 200 }).lean();
  assert.ok(reqRow, 'approval request for ₹200');

  const r4 = await send(token, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'debit', amount: 100000, reason: 'x' });
  assert.strictEqual(r4.status, 409, 'bigger than what is left');
  const r5 = await send(token, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 110, reason: 'x' });
  assert.strictEqual(r5.status, 200, 'exactly what is left still goes through');
  const r6 = await send(token, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 1, reason: 'x' });
  assert.strictEqual(r6.status, 409, 'nothing left now');
});

test('a failed adjustment does not use the limit', async () => {
  const token = await makeAdmin('Fail Check', [{ page: 'users_all', actions: ['view', 'process'] }], { financialLimit: 1000 });
  invalidateRoleCache();
  const empty = await User.create({ name: 'Empty Wallet', phone: '8000000009', isActive: true, wallet: { balance: 0 }, addresses: [{ city: 'Indore', addressLine1: 'z' }] });
  const bad = await send(token, `/api/admin/users/${empty._id}/wallet/adjust`, { type: 'debit', amount: 500, reason: 'x' });
  assert.strictEqual(bad.status, 400, JSON.stringify(bad.body));
  const id = adminIdOf(token);
  for (let i = 0; i < 20 && await AdminWalletUsage.countDocuments({ adminId: id }); i++) await new Promise((r) => setTimeout(r, 25));
  assert.strictEqual(await AdminWalletUsage.countDocuments({ adminId: id }), 0, 'the reserved amount was given back');
});

test('per day limit: yesterday\'s adjustments do not count; Super Admin list shows used / left / reset time', async () => {
  const token = await makeAdmin('Daily Admin', [{ page: 'users_all', actions: ['view', 'process'] }], { financialLimit: 1000, walletLimitPeriod: 'day' });
  invalidateRoleCache();
  const id = adminIdOf(token);
  await AdminWalletUsage.collection.insertOne({ adminId: new mongoose.Types.ObjectId(id), amount: 1000, createdAt: new Date(Date.now() - 36 * 3600 * 1000) });
  const r = await send(token, `/api/admin/users/${W.uIND._id}/wallet/adjust`, { type: 'credit', amount: 300, reason: 'x' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const { budgetFor } = require('../utils/adminAccess/walletBudget');
  const role = await Role.findOne({ name: 'Daily Admin' }).lean();
  const b = await budgetFor(id, role);
  assert.deepStrictEqual([b.used, b.left, b.period], [300, 700, 'day']);
  assert.ok(b.resetsAt > new Date() && b.resetsAt - new Date() <= 24 * 3600 * 1000, 'fills up again within a day');
});

// ── search + zone scope: the search must filter, and must never open other zones ──
test('zone admin search: finds only the matching record of their zone', async () => {
  const users = await get(W.both, '/api/admin/users?search=8000000001');
  assert.strictEqual(users.status, 200, JSON.stringify(users.body));
  const names = users.body.data.map((u) => u.name);
  assert.deepStrictEqual(names, ['Customer IND'], `users search -> ${names}`);
  const none = await get(W.both, '/api/admin/users?search=8000000002');
  assert.strictEqual(none.body.data.length, 0, 'the Dewas customer is not found by search');

  for (const url of ['/api/admin/vendors?search=Vendor', '/api/admin/vendors/wallets?search=Vendor']) {
    const res = await get(W.both, url);
    assert.strictEqual(res.status, 200, `${url} ${JSON.stringify(res.body).slice(0, 200)}`);
    const body = JSON.stringify(res.body);
    assert.ok(body.includes('Vendor IND'), `${url} finds the Indore vendor`);
    assert.ok(!body.includes('Vendor DWS'), `${url} must not show the Dewas vendor`);
  }
  const boss = await get(W.boss, '/api/admin/users?search=8000000002');
  assert.strictEqual(boss.body.data.length, 1, 'Super Admin search still finds everyone');
});
