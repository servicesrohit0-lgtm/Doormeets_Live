const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/** Admin > Bookings search box: booking #, service name, and now the customer's/vendor's own name or phone too. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';

let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'booking-list-search-test' });
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const Booking = require('../models/Booking');
const User = require('../models/User');
const Vendor = require('../models/Vendor');
require('../models/Service'); require('../models/Zone'); require('../models/Category');
const { getAllBookings } = require('../controllers/bookingControllers/adminBookingController');

const call = async (search) => {
  const req = { query: { search }, user: { role: 'super_admin' } };
  let out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await getAllBookings(req, res);
  return out.body;
};

const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const base = (over) => ({
  serviceId: new mongoose.Types.ObjectId(), serviceName: 'Furniture Repair', serviceCategory: 'x', basePrice: 500,
  address: { addressLine1: 'a', city: 'c', state: 's', pincode: '1' },
  scheduledDate: new Date(), scheduledTime: '10', timeSlot: { start: '10', end: '11' },
  status: 'completed', paymentStatus: 'success', finalAmount: 500, totalAmount: 500, ...over
});

test('searching a customer name or phone finds their bookings', async () => {
  const customer = await User.create({ name: `Ashwinni Dr ${Math.random()}`, phone: ph() });
  const other = await User.create({ name: 'Nobody Else', phone: ph() });
  await Booking.create(base({ userId: customer._id }));
  await Booking.create(base({ userId: other._id }));

  const byName = await call(customer.name.split(' ')[0]);
  assert.strictEqual(byName.pagination.total, 1);
  assert.strictEqual(String(byName.data[0].userId._id), String(customer._id));

  const byPhone = await call(customer.phone);
  assert.strictEqual(byPhone.pagination.total, 1);
});

test('searching a vendor name finds the bookings assigned to them', async () => {
  const user = await User.create({ name: 'Some Customer', phone: ph() });
  const vendor = await Vendor.create({ name: `Rushikesh ${Math.random()}`, phone: ph(), password: 'x' });
  await Booking.create(base({ userId: user._id, vendorId: vendor._id }));
  await Booking.create(base({ userId: user._id })); // no vendor, different booking — must not match

  const res = await call(vendor.name.split(' ')[0]);
  assert.strictEqual(res.pagination.total, 1);
  assert.strictEqual(String(res.data[0].vendorId._id), String(vendor._id));
});

test('booking number and service name search still work as before', async () => {
  const user = await User.create({ name: 'Plain Customer', phone: ph() });
  const b = await Booking.create(base({ userId: user._id, serviceName: 'Unique Sofa Cleaning XYZ' }));

  const byService = await call('Unique Sofa Cleaning');
  assert.ok(byService.data.some((r) => String(r._id) === String(b._id)));

  const byBookingNumber = await call(b.bookingNumber);
  assert.strictEqual(byBookingNumber.data[0].bookingNumber, b.bookingNumber);
});

test('a search term matching nobody and nothing returns an empty list, not an error', async () => {
  const res = await call('zzz-no-such-thing-zzz');
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.pagination.total, 0);
});
