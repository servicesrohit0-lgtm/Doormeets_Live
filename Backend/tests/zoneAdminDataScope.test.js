const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Zone admin data scope, end to end: an admin whose role covers only the Indore zone and a few pages
 * calls the real admin APIs (real login middleware, real access guard, real route files, mounted the way
 * server.js mounts them). Nothing from the Dewas zone may appear, a Dewas record opened by its id must be
 * refused, and a page the role does not include must be refused. Uses an in-memory MongoDB only.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-zone-scope';
const { generateAccessToken } = require('../utils/tokenService');
const { adminAccessGuard } = require('../utils/adminAccess/guard');
const { activityLogger } = require('../utils/adminAccess/activityLog');
const { sanitizePermissions, applyRoleToAdmin } = require('../utils/adminAccess/roleService');
const Admin = require('../models/Admin');
const Role = require('../models/Role');
const Zone = require('../models/Zone');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Worker = require('../models/Worker');
const Booking = require('../models/Booking');
const Withdrawal = require('../models/Withdrawal');
const Transaction = require('../models/Transaction');
require('../models/SubCategory');
require('../models/Category');

let mongod;
let app;
const W = {}; // the world: zones, records, tokens

const square = (lng, lat) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.2, lat], [lng + 0.2, lat + 0.2], [lng, lat + 0.2], [lng, lat]]] });

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'zone-admin-scope-test' });

  app = express();
  app.use(express.json());
  app.use(activityLogger);
  app.use(adminAccessGuard);
  app.use('/api/admin', require('../routes/admin-routes/dashboard.routes'));
  app.use('/api/admin', require('../routes/admin-routes/userManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/vendorManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/workerManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/bookingManagement.routes'));
  app.use('/api/admin', require('../routes/admin-routes/transactionManagement.routes'));
  app.use('/api/admin/settlements', require('../routes/admin-routes/settlementManagement.routes'));

  const indore = await Zone.create({ name: 'Indore', coordinates: square(75.7, 22.6) });
  const dewas = await Zone.create({ name: 'Dewas', coordinates: square(76.0, 22.9) });
  W.indore = indore; W.dewas = dewas;

  const vendor = (tag, zone, city, phone) => Vendor.create({
    name: `Vendor ${tag}`, businessName: `Vendor Business ${tag}`, phone, email: `v${tag}@x.test`,
    approvalStatus: 'approved', isActive: true, zoneId: zone._id, zoneIds: [zone._id], address: { city, fullAddress: `${city} road` }
  });
  W.vIND = await vendor('IND', indore, 'Indore', '9000000001');
  W.vDWS = await vendor('DWS', dewas, 'Dewas', '9000000002');

  W.uIND = await User.create({ name: 'Customer IND', phone: '8000000001', isActive: true });
  W.uDWS = await User.create({ name: 'Customer DWS', phone: '8000000002', isActive: true });

  W.wIND = await Worker.collection.insertOne({ name: 'Worker IND', phone: '7000000001', vendorId: W.vIND._id, zoneId: indore._id, zoneIds: [indore._id], approvalStatus: 'approved', isActive: true, createdAt: new Date() });
  W.wDWS = await Worker.collection.insertOne({ name: 'Worker DWS', phone: '7000000002', vendorId: W.vDWS._id, zoneId: dewas._id, zoneIds: [dewas._id], approvalStatus: 'approved', isActive: true, createdAt: new Date() });

  const booking = (tag, zone, user, v) => Booking.collection.insertOne({
    bookingNumber: `BK-${tag}`, zoneId: zone._id, userId: user._id, vendorId: v._id, status: 'completed',
    serviceCategory: 'Electrician', serviceName: `Service ${tag}`, finalAmount: tag === 'IND' ? 1111 : 2222, totalAmount: tag === 'IND' ? 1111 : 2222,
    paymentStatus: 'paid', paymentMethod: 'online', scheduledDate: new Date(), createdAt: new Date(), updatedAt: new Date()
  });
  W.bIND = await booking('IND', indore, W.uIND, W.vIND);
  W.bDWS = await booking('DWS', dewas, W.uDWS, W.vDWS);

  W.wdIND = await Withdrawal.create({ vendorId: W.vIND._id, userType: 'vendor', zoneId: indore._id, amount: 3333, netAmount: 3300, status: 'pending' });
  W.wdDWS = await Withdrawal.create({ vendorId: W.vDWS._id, userType: 'vendor', zoneId: dewas._id, amount: 4444, netAmount: 4400, status: 'pending' });
  await Transaction.collection.insertMany([
    { vendorId: W.vIND._id, zoneId: indore._id, type: 'credit', amount: 5555, status: 'completed', description: 'Txn IND', createdAt: new Date() },
    { vendorId: W.vDWS._id, zoneId: dewas._id, type: 'credit', amount: 6666, status: 'completed', description: 'Txn DWS', createdAt: new Date() }
  ]);

  // Indore zone admin: vendors, customers, bookings, workers, dashboard and withdrawals — not payments
  const role = await Role.create({
    name: 'Indore Zone Admin', code: 'INDORE_ZA', zoneScope: 'assigned', zones: [indore._id],
    permissions: sanitizePermissions([
      { page: 'dashboard', actions: ['view'] },
      { page: 'users_all', actions: ['view'] },
      { page: 'vendors_all', actions: ['view'] },
      { page: 'workers_all', actions: ['view'] },
      { page: 'bookings_all', actions: ['view'] },
      { page: 'settlements_withdrawals', actions: ['view'] }
    ])
  });
  const za = applyRoleToAdmin(new Admin({ name: 'Indore ZA', email: 'za@x.test', password: 'Passw0rd!x', role: 'ZONE_ADMIN' }), role);
  za.assignedZones = [indore._id];
  await za.save();
  const sa = await Admin.create({ name: 'Boss', email: 'boss@x.test', password: 'Passw0rd!x', role: 'SUPER_ADMIN' });
  W.za = za;
  W.zaToken = generateAccessToken({ userId: String(za._id), role: 'ADMIN' });
  W.saToken = generateAccessToken({ userId: String(sa._id), role: 'ADMIN' });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

const get = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
const text = (res) => JSON.stringify(res.body);

// every list the role can open shows the Indore record and nothing from Dewas
for (const [label, url, indMark, dwsMark] of [
  ['vendors list', '/api/admin/vendors', 'Vendor IND', 'Vendor DWS'],
  ['customers list', '/api/admin/users', 'Customer IND', 'Customer DWS'],
  ['bookings list', '/api/admin/bookings', 'BK-IND', 'BK-DWS'],
  ['workers list', '/api/admin/workers', 'Worker IND', 'Worker DWS'],
  ['withdrawal requests (money)', '/api/admin/settlements/withdrawals', '3333', '4444']
]) {
  test(`Indore zone admin · ${label}: only Indore data`, async () => {
    const res = await get(W.zaToken, url);
    assert.strictEqual(res.status, 200, `${url} -> ${res.status} ${text(res).slice(0, 200)}`);
    assert.ok(text(res).includes(indMark), `${label} shows the Indore record (${indMark})`);
    assert.ok(!text(res).includes(dwsMark), `${label} must not show the Dewas record (${dwsMark})`);
    const sup = await get(W.saToken, url);
    assert.ok(text(sup).includes(dwsMark), `Super Admin still sees Dewas in ${label}`);
  });
}

test('Indore zone admin · dashboard numbers count Indore only', async () => {
  const res = await get(W.zaToken, '/api/admin/dashboard/stats');
  assert.strictEqual(res.status, 200, text(res).slice(0, 200));
  const body = text(res);
  assert.ok(!body.includes('2222') && !body.includes('3333.00') , 'no Dewas money in the dashboard');
  const sup = text(await get(W.saToken, '/api/admin/dashboard/stats'));
  assert.notStrictEqual(body, sup, 'the zone admin dashboard differs from the all-zones one');
});

// a Dewas record opened by its id must not come back
for (const [label, url] of [
  ['booking by id', () => `/api/admin/bookings/${W.bDWS.insertedId}`],
  ['vendor by id', () => `/api/admin/vendors/${W.vDWS._id}`],
  ['customer by id', () => `/api/admin/users/${W.uDWS._id}`],
  ['worker by id', () => `/api/admin/workers/${W.wDWS.insertedId}`]
]) {
  test(`Indore zone admin · Dewas ${label} is refused`, async () => {
    const res = await get(W.zaToken, url());
    assert.ok([403, 404].includes(res.status), `Dewas ${label} -> ${res.status} ${text(res).slice(0, 160)}`);
    assert.ok(!/DWS|2222|4444/.test(text(res)) || res.status !== 200, 'no Dewas data in the answer');
  });
}

test('Indore zone admin · Indore booking by id opens', async () => {
  const res = await get(W.zaToken, `/api/admin/bookings/${W.bIND.insertedId}`);
  assert.strictEqual(res.status, 200, text(res).slice(0, 200));
  assert.ok(text(res).includes('BK-IND'));
});

// Transactions opens with All Bookings (routeRules: PAYMENT_VIEW or bookings_all), but only with Indore money
test('Indore zone admin · transactions show no Dewas money', async () => {
  const res = await get(W.zaToken, '/api/admin/transactions?search=Txn');
  assert.strictEqual(res.status, 200, `transactions -> ${res.status}`);
  assert.ok(!text(res).includes('6666'), 'no Dewas transaction, even when searching');
});
