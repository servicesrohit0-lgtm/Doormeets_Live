const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { getPaintingRevenue } = require('../controllers/adminControllers/adminDashboardController');
const PaintingJob = require('../models/PaintingJob');
const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const User = require('../models/User');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-revenue-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('painting revenue: this month and the month-wise total = painting jobs + every other booking', async () => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V', phone: ph(), approvalStatus: 'approved', isActive: true });
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12);
  const job = (total, extra) => PaintingJob.create({
    consultationId: new mongoose.Types.ObjectId(), quotationId: new mongoose.Types.ObjectId(), userId: user._id, vendorId: vendor._id, totalAmount: total, ...extra
  });
  // completed this month: 1000, advance online 400 + balance cash 600, settled
  await job(1000, { status: 'COMPLETED', completion: { completedAt: now }, advance: { amount: 400, status: 'paid', method: 'online' }, balance: { amount: 600, status: 'paid', method: 'cash' },
    payout: { settled: true, vendorNet: 760, platformNet: 169.49, creditedToWallet: 160, cashKept: 600, adminDue: 0 } });
  // completed last month: 2000
  await job(2000, { status: 'COMPLETED', completion: { completedAt: lastMonth }, advance: { amount: 500, status: 'paid', method: 'online' }, balance: { amount: 1500, status: 'paid', method: 'online' } });
  // still in progress: 3000, advance paid
  await job(3000, { status: 'IN_PROGRESS', advance: { amount: 600, status: 'paid', method: 'online' }, balance: { amount: 2400, status: 'none' } });
  // cancelled: must not count anywhere
  await job(9999, { status: 'CANCELLED' });

  const mk = (n, amount, completedAt) => Booking.create({
    bookingNumber: n, shortReference: n, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' }, status: 'completed', paymentStatus: 'success', paymentMethod: 'online',
    finalAmount: amount, totalAmount: amount, basePrice: amount, completedAt, address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }
  });
  await mk('DM-R1', 500, now);
  await mk('DM-R2', 700, lastMonth);

  const out = res();
  await getPaintingRevenue({ query: { months: 3 }, user: { role: 'SUPER_ADMIN' } }, out);
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  const d = out.body.data;
  assert.strictEqual(d.monthly.length, 3);
  const cur = d.monthly[2]; const prev = d.monthly[1];
  assert.strictEqual(cur.painting, 1000); assert.strictEqual(cur.otherBookings, 500); assert.strictEqual(cur.total, 1500, 'painting + other bookings');
  assert.strictEqual(prev.painting, 2000); assert.strictEqual(prev.otherBookings, 700); assert.strictEqual(prev.total, 2700);
  assert.strictEqual(d.thisMonth.total, 1500);
  assert.strictEqual(d.periodTotals.total, 4200);
  const p = d.painting;
  assert.strictEqual(p.jobs, 3, 'the cancelled job is left out');
  assert.strictEqual(p.completedValue, 3000); assert.strictEqual(p.inProgressValue, 3000);
  assert.strictEqual(p.collectedOnline, 400 + 500 + 1500 + 600); assert.strictEqual(p.collectedCash, 600);
  assert.strictEqual(p.toCollect, 3000 - 600 + 0, 'only the in-progress job still has money to come');
  assert.strictEqual(p.platformProfit, 169.49); assert.strictEqual(p.vendorPayouts, 760); assert.strictEqual(p.paidToWallet, 160);
  assert.strictEqual(p.unsettledJobs, 1, 'the 2000 job is complete but not settled yet');
});
