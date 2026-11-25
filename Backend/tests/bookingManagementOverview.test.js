const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/** Booking Management overview: today/this-month-vs-last-month counts and the "needs action" queue. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';

let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'booking-mgmt-overview-test' });
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const Booking = require('../models/Booking');
require('../models/Service'); // populated by getBookingAnalytics/getManagementOverview's .populate('serviceId', ...)
require('../models/Zone');
require('../models/Category');
require('../models/Vendor');
require('../models/IvrNumber');
const { getManagementOverview } = require('../controllers/bookingControllers/adminBookingController');

const call = async (fn, req) => {
  let out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await fn(req, res);
  return out;
};

const SUPER = { role: 'super_admin' };

const baseFields = () => ({
  userId: new mongoose.Types.ObjectId(),
  serviceId: new mongoose.Types.ObjectId(),
  serviceName: 'Test service',
  serviceCategory: 'Test category',
  basePrice: 500,
  address: { addressLine1: '1 Test St', city: 'Testville', state: 'TS', pincode: '123456' },
  scheduledDate: new Date(),
  scheduledTime: '10:00 AM',
  timeSlot: { start: '10:00 AM', end: '11:00 AM' },
  finalAmount: 500,
  totalAmount: 500
});

// create a booking, then force its createdAt. Mongoose's own updateOne() silently drops any
// $set on createdAt (the timestamps plugin protects it), so backdating one for a test has to go
// through the raw driver collection, not the Mongoose model.
const bookingAt = async (createdAt, overrides = {}) => {
  const b = await Booking.create({ ...baseFields(), status: 'pending', paymentStatus: 'success', ...overrides });
  await Booking.collection.updateOne({ _id: b._id }, { $set: { createdAt } });
  return b;
};

test('empty database: every count is zero, nothing needs action', async () => {
  await Booking.deleteMany({});
  const { status, body } = await call(getManagementOverview, { user: SUPER, query: {} });
  assert.strictEqual(status, 200);
  assert.strictEqual(body.stats.todayCount, 0);
  assert.strictEqual(body.stats.thisMonthCount, 0);
  assert.strictEqual(body.actionRequired.total, 0);
  assert.strictEqual(body.weeklySeries.length, 5);
  assert.strictEqual(body.dailySeries.length, 7);
  assert.deepStrictEqual(body.dailySeries.map((d) => d.day), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.strictEqual(body.monthlySeries.length, 6);
});

test('day-wise: this week vs the same weekday last week, and month-wise: a 6-month trend', async () => {
  await Booking.deleteMany({});
  const now = new Date();
  const weekday = (now.getDay() + 6) % 7; // Mon=0..Sun=6
  const thisMonday = new Date(now); thisMonday.setDate(now.getDate() - weekday); thisMonday.setHours(12, 0, 0, 0);
  const lastMonday = new Date(thisMonday); lastMonday.setDate(thisMonday.getDate() - 7);

  await bookingAt(thisMonday); // this week, Monday
  await bookingAt(thisMonday);
  await bookingAt(lastMonday); // last week, Monday — same weekday
  await bookingAt(now); // today, also feeds the monthly trend for the current month

  const { body } = await call(getManagementOverview, { user: SUPER, query: {} });
  const monday = body.dailySeries.find((d) => d.day === 'Mon');
  assert.strictEqual(monday.thisWeek, 2, 'two bookings landed on this week\'s Monday');
  assert.strictEqual(monday.lastWeek, 1, 'one booking landed on last week\'s Monday');

  const thisMonthLabel = body.monthlySeries[body.monthlySeries.length - 1];
  assert.ok(thisMonthLabel.count >= 1, 'the current month shows up in the trend with at least its own bookings');
});

test('today, this-month and last-month counts, and the % change between them', async () => {
  await Booking.deleteMany({});
  const now = new Date();
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12);

  await bookingAt(now); // today, also counts into this month
  await bookingAt(thisMonthStart); // earlier this month
  await bookingAt(lastMonthStart); // same day-of-month last month -> inside the comparable window
  await bookingAt(lastMonthStart); // a second one, so this month (2) vs comparable last month (2) is a flat 0%

  const { body } = await call(getManagementOverview, { user: SUPER, query: {} });
  assert.strictEqual(body.stats.todayCount, 1, 'only the one created "now" counts as today');
  assert.strictEqual(body.stats.thisMonthCount, 2, 'both this-month bookings count, regardless of day');
  assert.strictEqual(body.stats.lastMonthComparableCount, 2, 'both same-day-of-month last-month bookings count');
  assert.strictEqual(body.stats.monthChangePercent, 0, '2 vs 2 is no change');
});

test('a pay-first booking that never got paid for is not counted at all (matches the main list)', async () => {
  await Booking.deleteMany({});
  await bookingAt(new Date(), { status: 'awaiting_payment', vendorId: null, paymentStatus: 'pending' });
  const { body } = await call(getManagementOverview, { user: SUPER, query: {} });
  assert.strictEqual(body.stats.todayCount, 0);
});

test('action required: pending (no vendor) first, then cancellation request, then awaiting vendor accept; no_vendors is excluded', async () => {
  await Booking.deleteMany({});
  const now = new Date();
  await bookingAt(now, { status: 'requested', assignedByAdmin: true }); // sent to vendor, not yet accepted
  await bookingAt(now, { status: 'assigned', cancelRequestStatus: 'pending' }); // cancellation awaiting a decision
  await bookingAt(now, { status: 'pending_admin' }); // nobody assigned yet — most urgent
  await bookingAt(now, { status: 'no_vendors' }); // terminal/cancelled — must NOT appear
  await bookingAt(now, { status: 'completed' }); // finished — must NOT appear

  const { body } = await call(getManagementOverview, { user: SUPER, query: {} });
  assert.strictEqual(body.actionRequired.total, 3);
  assert.strictEqual(body.actionRequired.pendingAdminCount, 1);
  assert.strictEqual(body.actionRequired.cancelRequestCount, 1);
  assert.strictEqual(body.actionRequired.awaitingAcceptCount, 1);

  const reasons = body.actionRequired.items.map((i) => i.actionReason);
  assert.deepStrictEqual(reasons, ['no_vendor', 'cancel_request', 'awaiting_vendor_accept'], 'pending (no vendor) sorts to the top');
});

test('a zone-scoped admin only sees their own zone\'s numbers', async () => {
  await Booking.deleteMany({});
  const myZone = new mongoose.Types.ObjectId();
  const otherZone = new mongoose.Types.ObjectId();
  await bookingAt(new Date(), { zoneId: myZone, status: 'pending_admin' });
  await bookingAt(new Date(), { zoneId: otherZone, status: 'pending_admin' });

  const zoneAdmin = { role: 'ZONE_ADMIN', assignedZones: [myZone] };
  const { body } = await call(getManagementOverview, { user: zoneAdmin, query: {} });
  assert.strictEqual(body.stats.todayCount, 1, 'only the booking in the admin\'s own zone is counted');
  assert.strictEqual(body.actionRequired.total, 1);
});
