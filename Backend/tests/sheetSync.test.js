const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/** Google Sheet sync: users are written as "User", flip to "Customer" after a completed booking; a fake web app stands in for the sheet. */
let mongod, server; const received = [];
test.before(async () => {
  mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'sheet-sync-test' });
  server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const j = JSON.parse(b); received.push(j);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(j.secret === 'right-secret' ? { ok: true, updated: 0, added: j.rows.length } : { ok: false, error: 'unauthorized' }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.SHEET_SYNC_URL = `http://127.0.0.1:${server.address().port}/exec`;
  process.env.SHEET_SYNC_SECRET = 'right-secret';
});
test.after(async () => { server.close(); await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const User = require('../models/User');
const Booking = require('../models/Booking');
const sheet = require('../services/sheetSyncService');
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

test('everyone goes to the sheet as User; a completed booking makes the row Customer', async () => {
  const a = await User.create({ name: 'Asha', phone: ph(), isActive: true });
  const b = await User.create({ name: 'Bhanu', phone: ph(), isActive: true });
  await Booking.create({ bookingNumber: `DM-SH${Math.floor(Math.random() * 1e6)}`, userId: b._id, vendorId: new mongoose.Types.ObjectId(), serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan', serviceCategory: 'Electrician', bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4h' }, status: 'completed', paymentStatus: 'pending', paymentMethod: 'cash', finalAmount: 500, totalAmount: 500, basePrice: 500, completedAt: new Date(), address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' } });
  received.length = 0;
  const r = await sheet.pushAll();
  assert.ok(r.rows >= 2);
  const rows = received.flatMap((x) => x.rows);
  const rowA = rows.find((x) => x[1] === a.phone); const rowB = rows.find((x) => x[1] === b.phone);
  assert.strictEqual(rowA[4], 'User'); assert.strictEqual(rowA[6], '');
  assert.strictEqual(rowB[4], 'Customer'); assert.ok(rowB[6], 'Customer since is filled');
  assert.strictEqual(received[0].headers.length, 9); assert.strictEqual(received[0].headers[8], 'Tags');
});

test('one person can be synced alone, and a wrong secret is reported, not swallowed', async () => {
  const c = await User.create({ name: 'Chitra', phone: ph(), isActive: true });
  received.length = 0;
  const r = await sheet.syncUsers([c._id]);
  assert.strictEqual(r.rows, 1); assert.strictEqual(received[0].rows[0][0], 'Chitra');
  process.env.SHEET_SYNC_SECRET = 'wrong';
  await assert.rejects(() => sheet.syncUsers([c._id]), /unauthorized/);
  process.env.SHEET_SYNC_SECRET = 'right-secret';
});

test('without the settings the sync is off and says so', async () => {
  const keep = process.env.SHEET_SYNC_URL; delete process.env.SHEET_SYNC_URL;
  assert.strictEqual(sheet.status().configured, false);
  await assert.rejects(() => sheet.syncUsers(null), /not connected/);
  process.env.SHEET_SYNC_URL = keep;
});

test('a new sign-up is queued automatically', async () => {
  received.length = 0;
  const d = await User.create({ name: 'Deepak', phone: ph(), isActive: true });
  await new Promise((x) => setTimeout(x, 5600));
  const rows = received.flatMap((x) => x.rows);
  assert.ok(rows.some((x) => x[1] === d.phone && x[4] === 'User'));
});

test('vendors go to their own Vendors tab, with no documents, and a new vendor is queued', async () => {
  const Vendor = require('../models/Vendor');
  const v = await Vendor.create({ name: 'Vikram', businessName: 'VK Electric', phone: ph(), approvalStatus: 'approved', isActive: true, address: { city: 'Indore' }, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  received.length = 0;
  await sheet.syncVendors([v._id]);
  assert.strictEqual(received[0].tab, 'Vendors');
  assert.deepStrictEqual(received[0].headers, sheet.VENDOR_HEADERS);
  const row = received[0].rows[0];
  assert.strictEqual(row[0], 'Vikram'); assert.strictEqual(row[2], 'VK Electric'); assert.strictEqual(row[4], 'Indore'); assert.strictEqual(row[7], 'Approved');
  assert.ok(!JSON.stringify(received[0]).match(/aadhar|pan|bank/i), 'no documents or bank details');
  received.length = 0;
  const w = await Vendor.create({ name: 'Wasim', phone: ph(), isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  await new Promise((x) => setTimeout(x, 5600));
  assert.ok(received.flatMap((x) => x.rows).some((r) => r[1] === w.phone && r[7] === 'Signup only'));
});

test('vendors can have a sheet of their own: sent to the vendors URL, with its own secret and no tab', async () => {
  const Vendor = require('../models/Vendor');
  const own = []; const srv2 = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const j = JSON.parse(b); own.push(j); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(j.secret === 'vendor-secret' ? { ok: true } : { ok: false, error: 'unauthorized' })); }); });
  await new Promise((r) => srv2.listen(0, r));
  process.env.SHEET_SYNC_VENDORS_URL = `http://127.0.0.1:${srv2.address().port}/exec`; process.env.SHEET_SYNC_VENDORS_SECRET = 'vendor-secret';
  const v = await Vendor.create({ name: 'Zubair', phone: ph(), approvalStatus: 'approved', isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  received.length = 0;
  await sheet.syncVendors([v._id]);
  assert.strictEqual(received.length, 0, 'nothing goes to the users sheet');
  assert.strictEqual(own.length, 1); assert.strictEqual(own[0].tab, undefined); assert.strictEqual(own[0].rows[0][0], 'Zubair');
  assert.deepStrictEqual(own[0].headers, sheet.VENDOR_HEADERS);
  delete process.env.SHEET_SYNC_VENDORS_URL; delete process.env.SHEET_SYNC_VENDORS_SECRET; srv2.close();
});

test('tags go to the Tags column (tags only, sorted), for users and for vendors', async () => {
  const CrmTag = require('../models/CrmTag'); const Vendor = require('../models/Vendor');
  const mk = (name, kind) => CrmTag.create({ name, kind, color: '#888888' });
  const [t1, t2, pr] = await Promise.all([mk('Interested', 'tag'), mk('Call back', 'tag'), mk('Hot', 'priority')]);
  const u = await User.create({ name: 'Esha', phone: ph(), isActive: true, crm: { tags: [t1._id, t2._id], priority: pr._id } });
  received.length = 0;
  await sheet.syncUsers([u._id]);
  assert.strictEqual(received[0].rows[0][8], 'Call back, Interested', 'tags only, A-Z; the priority is not a tag');
  const plain = await User.create({ name: 'Farah', phone: ph(), isActive: true });
  received.length = 0; await sheet.syncUsers([plain._id]);
  assert.strictEqual(received[0].rows[0][8], '');
  const v = await Vendor.create({ name: 'Gopal', phone: ph(), approvalStatus: 'approved', isActive: true, crm: { tags: [t1._id] }, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  received.length = 0; await sheet.syncVendors([v._id]);
  assert.strictEqual(received[0].headers[10], 'Tags'); assert.strictEqual(received[0].rows[0][10], 'Interested');
});
