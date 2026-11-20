const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { getPaymentTransactions } = require('../controllers/adminControllers/reportController');
const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
require('../models/Service');

/**
 * Transaction report (Admin > Payments > Reports): only completed + paid bookings, dated in IST, totals over the WHOLE
 * range (not the page on screen), and the CSV holds every row.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; o.header = () => o; o.setHeader = () => o; o.send = (t) => { o.csv = t; return o; }; return o; };
const call = async (query) => { const r = res(); await getPaymentTransactions({ query, user: { role: 'SUPER_ADMIN' } }, r); return r; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'payment-report-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('transaction report: right rows, IST dates, totals over every row, full CSV', async () => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V', phone: ph(), approvalStatus: 'approved', isActive: true });
  let n = 0;
  const mk = (extra) => { n += 1; return Booking.create({
    bookingNumber: `DM-T${n}`, shortReference: `DM-T${n}`, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' },
    status: 'completed', paymentStatus: 'success', paymentMethod: 'online', finalAmount: 100, totalAmount: 100, basePrice: 100, vendorShare: 80, adminCommission: 20,
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...extra }); };

  // 60 completed + paid bookings inside 20 Oct .. 20 Nov (IST): more than one page of 50
  for (let i = 0; i < 60; i += 1) await mk({ completedAt: new Date('2026-11-05T10:00:00Z') });
  // the IST edges: 20 Oct 00:30 IST (= 19 Oct 19:00 UTC) is IN, 21 Oct 00:30 IST (= 20 Oct 19:00 UTC) is out of 20 Oct..20 Oct
  await mk({ completedAt: new Date('2026-10-19T19:00:00Z'), finalAmount: 500, vendorShare: 400, adminCommission: 100 });
  await mk({ completedAt: new Date('2026-11-20T18:00:00Z'), finalAmount: 300, vendorShare: 240, adminCommission: 60 }); // 20 Nov 23:30 IST: in
  await mk({ completedAt: new Date('2026-11-21T01:00:00Z'), finalAmount: 999 });                                          // 21 Nov 06:30 IST: out
  // not transactions: cancelled, unpaid, still running
  await mk({ status: 'cancelled', completedAt: undefined, finalAmount: 777, paymentStatus: 'pending', createdAt: new Date('2026-11-05T10:00:00Z') });
  await mk({ status: 'visited', completedAt: undefined, finalAmount: 888, paymentStatus: 'pending', createdAt: new Date('2026-11-06T10:00:00Z') });

  const out = await call({ startDate: '2026-10-20', endDate: '2026-11-20' });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  const t = out.body.totals;
  assert.strictEqual(t.transactions, 62, '60 + the two edge bookings that are inside');
  assert.strictEqual(t.totalAmount, 60 * 100 + 500 + 300, 'cancelled, unpaid and running bookings are not counted; totals cover both pages');
  assert.strictEqual(t.totalCommission, 60 * 20 + 100 + 60, 'the real admin commission, not a guessed 20%');
  assert.strictEqual(t.totalVendorEarnings, 60 * 80 + 400 + 240);
  assert.strictEqual(t.totalAmount, t.totalCommission + t.totalVendorEarnings, 'platform + vendor = what the customers paid');
  assert.strictEqual(out.body.data.length, 50, 'the screen still pages');
  assert.strictEqual(out.body.pagination.total, 62);

  const page2 = await call({ startDate: '2026-10-20', endDate: '2026-11-20', page: 2 });
  assert.strictEqual(page2.body.data.length, 12);
  assert.strictEqual(page2.body.totals.totalAmount, t.totalAmount, 'the totals do not change with the page');

  const csv = await call({ startDate: '2026-10-20', endDate: '2026-11-20', format: 'csv' });
  const lines = csv.csv.trim().split('\n');
  assert.strictEqual(lines.length, 1 + 62 + 1, 'header + every transaction + the total line');
  assert.match(lines[1], /^"\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}"/, 'a readable IST date');
  assert.ok(/TOTAL/.test(lines[lines.length - 1]) && lines[lines.length - 1].includes('"6800"'), 'the total line');
});
