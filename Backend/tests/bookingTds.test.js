const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { processBookingCompletion } = require('../services/commissionService');
const Booking = require('../models/Booking');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Settings = require('../models/Settings');
require('../models/Service');

/**
 * TDS on every booking: 1% (Settings.tdsPercentage) of the vendor's profit, after SGST / CGST / commission, is withheld
 * when the booking completes. The vendor's payout is net of it; cash bookings owe it to admin; it is recorded once on the
 * booking and as a tds_deduction ledger line; and the withdrawal no longer takes a second TDS.
 */
let mongod;
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const r2 = (n) => Math.round(n * 100) / 100;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'booking-tds-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const mk = async (method, extra = {}) => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'V', phone: ph(), approvalStatus: 'approved', isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  const n = `DM-TDS${Math.floor(Math.random() * 1e6)}`;
  const booking = await Booking.create({
    bookingNumber: n, shortReference: n, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' },
    status: 'completed', paymentStatus: 'pending', paymentMethod: method, finalAmount: 1000, totalAmount: 1000, basePrice: 1000, completedAt: new Date(),
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...extra
  });
  return { user, vendor, booking };
};

test('online booking: 1% TDS comes out of the vendor profit, the wallet gets the net, the ledger and the booking record it', async () => {
  await Settings.create({ type: 'global', tdsPercentage: 1 }).catch(() => Settings.updateOne({ type: 'global' }, { $set: { tdsPercentage: 1, tdsDeductOn: 'booking' } }));
  const { vendor, booking } = await mk('online', { userGstNumber: '23ABCDE1234F1Z5' });
  const out = await processBookingCompletion(booking._id);
  assert.strictEqual(out.success, true, JSON.stringify(out));
  const b = await Booking.findById(booking._id);
  assert.ok(b.vendorTds > 0, 'TDS was withheld');
  assert.strictEqual(b.tdsPercentage, 1);
  assert.strictEqual(b.vendorTds, r2(b.tdsBase * 0.01), '1% of the vendor profit (after SGST / CGST / commission)');
  assert.strictEqual(b.vendorShare, r2(b.tdsBase - b.vendorTds), 'the vendor payout is net of the TDS');

  const v = await Vendor.findById(vendor._id);
  assert.strictEqual(v.wallet.earnings, b.vendorShare, 'the wallet earning is the net, after TDS');
  const tx = await Transaction.find({ bookingId: booking._id, type: 'tds_deduction' });
  assert.strictEqual(tx.length, 1);
  assert.strictEqual(tx[0].amount, b.vendorTds);
  assert.strictEqual(tx[0].metadata.customerGstNo, '23ABCDE1234F1Z5');

  // a retry recomputes from scratch and still withholds the TDS exactly once on the ledger
  await Booking.updateOne({ _id: booking._id }, { $set: { commissionStatus: 'none', vendorTds: 0 } });
  await processBookingCompletion(booking._id);
  assert.strictEqual((await Booking.findById(booking._id)).vendorShare, b.vendorShare, 'same net payout on a retry');
  assert.strictEqual(await Transaction.countDocuments({ bookingId: booking._id, type: 'tds_deduction' }), 1, 'one ledger line only');
});

test('cash booking: the vendor owes admin the TDS too (admin due = cash - net payout)', async () => {
  const { vendor, booking } = await mk('cash');
  await processBookingCompletion(booking._id);
  const b = await Booking.findById(booking._id);
  assert.ok(b.vendorTds > 0);
  const v = await Vendor.findById(vendor._id);
  assert.strictEqual(v.wallet.dues, r2(1000 - b.vendorShare), 'dues = what the vendor holds beyond their net payout, TDS included');
  assert.strictEqual(v.wallet.credits, 0);
});

test('earning TDS rate 0 takes nothing on the booking (the withdrawal TDS has its own rate)', async () => {
  await Settings.updateOne({ type: 'global' }, { $set: { tdsPercentage: 0, tdsWithdrawalPercentage: 2 } });
  const { booking } = await mk('online');
  await processBookingCompletion(booking._id);
  const b = await Booking.findById(booking._id);
  assert.strictEqual(b.vendorTds, 0);
  assert.strictEqual(await Transaction.countDocuments({ bookingId: booking._id, type: 'tds_deduction' }), 0);
  await Settings.updateOne({ type: 'global' }, { $set: { tdsPercentage: 1, tdsWithdrawalPercentage: 0 } });
});
