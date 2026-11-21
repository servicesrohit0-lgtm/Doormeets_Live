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
 * Transaction report (Admin > Payments > Reports): completed + paid bookings of the BOOKING date range (IST), totals over
 * the WHOLE range, the full CSV, and the amount split into platform earning / platform tax / vendor earning / vendor tax
 * so that the four always add up to the amount.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; o.header = () => o; o.setHeader = () => o; o.send = (t) => { o.csv = t; return o; }; return o; };
const call = async (query) => { const r = res(); await getPaymentTransactions({ query, user: { role: 'SUPER_ADMIN' } }, r); return r; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const r2 = (n) => Math.round(n * 100) / 100;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'payment-report-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('transaction report: right rows (by booking date, IST), four-way split that adds up, totals over every row, full CSV', async () => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V', phone: ph(), approvalStatus: 'approved', isActive: true });
  let n = 0;
  // 796 = platform earning 200 + platform tax 36 + vendor earning 528.01 + vendor tax 26.66 + TDS 5.33 (1% of the vendor's 533.34 profit)
  const mk = (extra) => { n += 1; return Booking.create({
    bookingNumber: `DM-T${n}`, shortReference: `DM-T${n}`, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' },
    status: 'completed', paymentStatus: 'success', paymentMethod: 'online', finalAmount: 796, totalAmount: 796, basePrice: 796,
    vendorShare: 528.01, vendorTds: 5.33, adminCommission: 262.66, adminMarginGross: 236, adminMarginNet: 200, adminMarginGst: 36, taxBreakdown: { vendor: { taxPaid: 26.66 } },
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...extra }); };

  // 60 completed + paid bookings inside 20 Oct .. 20 Nov (IST): more than one page of 50
  for (let i = 0; i < 60; i += 1) await mk({ createdAt: new Date('2026-11-05T10:00:00Z'), completedAt: new Date('2026-11-05T12:00:00Z') });
  // booked on 31 Oct (20:45 IST) and completed on 1 Nov: belongs to the October report
  await mk({ bookingNumber: 'DM-8XG3K', shortReference: 'DM-8XG3K', userGstNumber: '23ABCDE1234F1Z5', createdAt: new Date('2026-10-31T15:15:28Z'), completedAt: new Date('2026-11-01T13:16:45Z') });
  // IST edges of the booking date: 20 Oct 00:30 IST is in, 21 Nov 06:30 IST is out
  await mk({ createdAt: new Date('2026-10-19T19:00:00Z'), completedAt: new Date('2026-10-21T10:00:00Z') });
  await mk({ createdAt: new Date('2026-11-21T01:00:00Z'), completedAt: new Date('2026-11-21T10:00:00Z') });
  // not transactions: cancelled, unpaid, still running
  await mk({ status: 'cancelled', completedAt: undefined, finalAmount: 777, paymentStatus: 'pending', createdAt: new Date('2026-11-05T10:00:00Z') });
  await mk({ status: 'visited', completedAt: undefined, finalAmount: 888, paymentStatus: 'pending', createdAt: new Date('2026-11-06T10:00:00Z') });

  const out = await call({ startDate: '2026-10-20', endDate: '2026-11-20' });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  const t = out.body.totals;
  assert.strictEqual(t.transactions, 62, '60 + the 31 Oct booking + the 20 Oct 00:30 edge');
  assert.strictEqual(t.totalAmount, 62 * 796);
  assert.strictEqual(t.totalPlatformEarning, 62 * 200);
  assert.strictEqual(t.totalPlatformTax, 62 * 36);
  assert.strictEqual(t.totalVendorEarning, r2(62 * 528.01));
  assert.strictEqual(t.totalTds, r2(62 * 5.33));
  assert.strictEqual(t.totalVendorTax, r2(62 * 26.66));
  assert.strictEqual(r2(t.totalPlatformEarning + t.totalPlatformTax + t.totalVendorEarning + t.totalVendorTax + t.totalTds), t.totalAmount, 'the five parts add up to the total amount');
  assert.strictEqual(out.body.data.length, 50, 'the screen still pages');
  out.body.data.forEach((r) => assert.strictEqual(r2(r.platformEarning + r.platformTax + r.vendorEarning + r.vendorTax + r.tds), r.amount, `${r.bookingNumber}: parts = amount`));

  // the 31 Oct booking is in the October report, and its row is split correctly
  const oct = await call({ startDate: '2026-10-01', endDate: '2026-10-31' });
  const row = oct.body.data.find((r) => r.bookingNumber === 'DM-8XG3K');
  assert.ok(row, 'booked on 31 Oct, so it is in the 1-31 Oct report even though it was completed on 1 Nov');
  assert.deepStrictEqual([row.amount, row.platformEarning, row.platformTax, row.vendorEarning, row.vendorTax, row.tds], [796, 200, 36, 528.01, 26.66, 5.33]);
  assert.strictEqual(row.gstNo, '23ABCDE1234F1Z5', "the customer's GST number");
  assert.strictEqual(oct.body.data.find((r) => r.bookingNumber !== 'DM-8XG3K').gstNo, null, 'no GST number given -> null');
  const novOnly = await call({ startDate: '2026-11-01', endDate: '2026-11-30' });
  assert.ok(!novOnly.body.data.some((r) => r.bookingNumber === 'DM-8XG3K'), 'and not in November');
  // by completion date instead
  const byDone = await call({ startDate: '2026-11-01', endDate: '2026-11-01', dateBy: 'completed' });
  assert.ok(byDone.body.data.some((r) => r.bookingNumber === 'DM-8XG3K'));

  const page2 = await call({ startDate: '2026-10-20', endDate: '2026-11-20', page: 2 });
  assert.strictEqual(page2.body.data.length, 12);
  assert.strictEqual(page2.body.totals.totalAmount, t.totalAmount, 'the totals do not change with the page');

  const csv = await call({ startDate: '2026-10-20', endDate: '2026-11-20', format: 'csv' });
  const lines = csv.csv.trim().split('\n');
  assert.strictEqual(lines.length, 1 + 62 + 1, 'header + every transaction + the total line');
  assert.strictEqual(lines[0], 'date,completedOn,bookingNumber,service,customer,vendor,amount,platformEarning,platformTax,vendorEarning,vendorTax,tds,gstNo,billCheck,paymentMethod,paymentStatus,bookingStatus,transactionId');
  assert.ok(/TOTAL/.test(lines[lines.length - 1]) && lines[lines.length - 1].includes(`"${t.totalAmount}"`), 'the total line');
});

test('a booking where the platform paid the vendor more than the customer paid shows a negative platform earning, and still adds up', async () => {
  const user = await User.create({ name: 'Cust2', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V2', phone: ph(), approvalStatus: 'approved', isActive: true });
  await Booking.create({
    bookingNumber: 'DM-NEG1', shortReference: 'DM-NEG1', userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'x', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' }, status: 'completed', paymentStatus: 'success', paymentMethod: 'cash',
    finalAmount: 378, totalAmount: 378, basePrice: 378, vendorShare: 575.24, adminCommission: -197.24, taxBreakdown: { vendor: { taxPaid: 28.76 } }, createdAt: new Date('2026-12-05T10:00:00Z'), completedAt: new Date('2026-12-05T11:00:00Z'),
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }
  });
  const out = await call({ startDate: '2026-12-01', endDate: '2026-12-31' });
  const r = out.body.data[0];
  assert.strictEqual(r.platformEarning, -226);
  assert.strictEqual(r2(r.platformEarning + r.platformTax + r.vendorEarning + r.vendorTax + r.tds), 378);
});

test('TDS register: booking-wise and vendor-wise, with the customer GST number or null', async () => {
  const { getTdsRegister } = require('../controllers/adminControllers/reportController');
  const user = await User.create({ name: 'Cust3', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V3', phone: ph(), approvalStatus: 'approved', isActive: true, pan: { number: 'ABCDE1234F' } });
  const mkB = (n, extra) => Booking.create({
    bookingNumber: n, shortReference: n, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' }, status: 'completed', paymentStatus: 'success', paymentMethod: 'online',
    finalAmount: 100, totalAmount: 100, basePrice: 100, vendorShare: 49.5, vendorTds: 0.5, tdsBase: 50, tdsPercentage: 1, address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...extra });
  await mkB('DM-TDSA', { completedAt: new Date('2027-01-10T10:00:00Z'), userGstNumber: '27AAAAA0000A1Z5' });
  await mkB('DM-TDSB', { completedAt: new Date('2027-01-20T10:00:00Z') });
  await mkB('DM-TDSC', { completedAt: new Date('2027-02-20T10:00:00Z') }); // another month
  await mkB('DM-NOTDS', { completedAt: new Date('2027-01-12T10:00:00Z'), vendorTds: 0, tdsBase: 0 });

  const call2 = async (q) => { const r = res(); await getTdsRegister({ query: q, user: { role: 'SUPER_ADMIN' } }, r); return r; };
  const jan = await call2({ startDate: '2027-01-01', endDate: '2027-01-31' });
  assert.strictEqual(jan.body.data.length, 2, 'only bookings with TDS, only in January');
  assert.strictEqual(jan.body.totals.totalTds, 1); assert.strictEqual(jan.body.totals.totalBase, 100);
  const a = jan.body.data.find((r) => r.reference === 'DM-TDSA');
  assert.deepStrictEqual([a.tdsBase, a.tdsRate, a.tds, a.customerGstNo, a.vendorPan], [50, 1, 0.5, '27AAAAA0000A1Z5', 'ABCDE1234F']);
  assert.strictEqual(jan.body.data.find((r) => r.reference === 'DM-TDSB').customerGstNo, null);
  const byVendor = await call2({ startDate: '2027-01-01', endDate: '2027-02-28', view: 'vendor' });
  assert.strictEqual(byVendor.body.data.length, 1); assert.strictEqual(byVendor.body.data[0].tds, 1.5); assert.strictEqual(byVendor.body.data[0].entries, 3);
  const csv = await call2({ startDate: '2027-01-01', endDate: '2027-01-31', format: 'csv' });
  const lines = csv.csv.trim().split('\n');
  assert.strictEqual(lines.length, 1 + 2 + 1); assert.ok(lines[0].startsWith('date,source,reference,vendor'));
  assert.ok(lines[lines.length - 1].includes('TOTAL'));
});

test('TDS register: service-wise view groups the TDS by service and adds up to the total', async () => {
  const { getTdsRegister } = require('../controllers/adminControllers/reportController');
  let out; const res = { status() { return this; }, json(b) { out = b; return this; } };
  await getTdsRegister({ query: { view: 'service' }, user: { role: 'SUPER_ADMIN' } }, res);
  assert.ok(Array.isArray(out.data));
  const sum = Math.round(out.data.reduce((t, r) => t + r.tds, 0) * 100) / 100;
  assert.strictEqual(sum, out.totals.totalTds);
});
