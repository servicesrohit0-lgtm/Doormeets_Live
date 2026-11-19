const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Online bookings are pay-first: the booking waits in `awaiting_payment` (no vendor search) and the
 * verified payment is what starts the search. COD has no payment step at all. A booking nobody paid
 * for is not listed to the customer and is cancelled by the scheduler.
 */
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'test_secret';

const { verifyPaymentWebhook } = require('../controllers/paymentControllers/paymentController');
const { getUserBookings } = require('../controllers/bookingControllers/userBookingController');
const Booking = require('../models/Booking');
const User = require('../models/User');
const Service = require('../models/Service');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { body = {}, query = {}, user, params = {} } = {}) => { const r = res(); await fn({ body, query, user, params }, r); return r; };

test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'pay-first-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('an unpaid pay-first booking is hidden from the customer; its verified payment starts the vendor search', async () => {
  const customer = await User.create({ name: 'Asha', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  const service = await Service.create({ title: 'Fan repair', basePrice: 500, status: 'active' }).catch(() => null);

  const booking = await Booking.create({
    bookingNumber: 'DM-PAYFIRST', shortReference: 'DM-PAYFIRST', userId: customer._id, vendorId: null,
    serviceId: service?._id, serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' }, status: 'awaiting_payment', paymentStatus: 'pending', paymentMethod: 'online',
    finalAmount: 500, totalAmount: 500, basePrice: 500, razorpayOrderId: 'order_PF1',
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001', lat: 22.7, lng: 75.8 }
  });

  const unpaidList = await call(getUserBookings, { user: { id: customer._id } });
  assert.ok(!unpaidList.body.data.some((b) => String(b._id) === String(booking._id)), 'an unpaid pay-first booking is not listed');

  // the scheduler is told to start the search only after the payment is verified
  const scheduler = require('../services/bookingScheduler');
  const broadcasts = [];
  const real = scheduler.getScheduler;
  scheduler.getScheduler = () => ({ broadcastBookingSearch: async (id) => { broadcasts.push(id); return true; } });
  try {
    const sig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_PF1|pay_PF1').digest('hex');
    const paid = await call(verifyPaymentWebhook, { user: { id: customer._id }, body: { razorpay_order_id: 'order_PF1', razorpay_payment_id: 'pay_PF1', razorpay_signature: sig } });
    assert.ok([200, 201].includes(paid.statusCode), JSON.stringify(paid.body));
  } finally {
    scheduler.getScheduler = real;
  }

  const after = await Booking.findById(booking._id);
  assert.strictEqual(after.status, 'searching', 'paid -> the vendor search starts');
  assert.strictEqual(String(after.paymentStatus).toLowerCase(), 'success');
  assert.deepStrictEqual(broadcasts, [String(booking._id)], 'and the broadcast went out');

  const paidList = await call(getUserBookings, { user: { id: customer._id } });
  assert.ok(paidList.body.data.some((b) => String(b._id) === String(booking._id)), 'a paid booking is listed');
});

test('a paid booking is cancelled directly (and refunded) within 3 minutes; later it becomes a request for admin', async () => {
  const { cancelBooking } = require('../controllers/bookingControllers/userBookingController');
  const customer = await User.create({ name: 'Ravi', phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  const svc = await Service.findOne({}).select('_id').lean();
  const mk = (n, createdAt) => Booking.create({
    bookingNumber: n, shortReference: n, userId: customer._id, vendorId: null, serviceId: svc?._id || new mongoose.Types.ObjectId(), serviceName: 'Fan repair', serviceCategory: 'Electrician',
    bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' },
    status: 'searching', paymentStatus: 'success', paymentMethod: 'online', finalAmount: 500, totalAmount: 500, basePrice: 500,
    address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...(createdAt ? { createdAt } : {})
  });

  const fresh = await mk('DM-FRESH');
  const r1 = await call(cancelBooking, { user: { id: customer._id }, params: { id: fresh._id }, body: { cancellationReason: 'Changed my mind' } });
  assert.strictEqual(r1.statusCode, 200, JSON.stringify(r1.body));
  const after = await Booking.findById(fresh._id);
  assert.strictEqual(after.status, 'cancelled', 'cancelled right away, no admin approval');
  assert.ok(!after.cancelRequestStatus || after.cancelRequestStatus === 'none');
  assert.strictEqual((await User.findById(customer._id)).wallet.balance, 500, 'the money is back in the wallet');

  const old = await mk('DM-OLD', new Date(Date.now() - 10 * 60 * 1000));
  await Booking.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } }, { timestamps: false });
  const r2 = await call(cancelBooking, { user: { id: customer._id }, params: { id: old._id }, body: { cancellationReason: 'Late' } });
  assert.strictEqual(r2.statusCode, 200);
  const late = await Booking.findById(old._id);
  assert.strictEqual(late.cancelRequestStatus, 'pending', 'after 3 minutes a paid booking needs admin approval');
  assert.notStrictEqual(late.status, 'cancelled');
});
