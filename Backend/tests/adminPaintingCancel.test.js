const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { cancelBooking, getBookingById } = require('../controllers/bookingControllers/adminBookingController');
const Booking = require('../models/Booking');
const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintingJob = require('../models/PaintingJob');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
require('fs').readdirSync(require('path').join(__dirname, '../models')).filter((f) => f.endsWith('.js')).forEach((f) => { try { require('../models/' + f); } catch (e) { /* a helper file, not a model */ } });

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'paint-cancel-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const mkBooking = async (user, vendor, n, extra = {}) => Booking.create({
  bookingNumber: n, shortReference: n, userId: user._id, vendorId: vendor._id, serviceId: new mongoose.Types.ObjectId(), serviceName: 'Painting Site Survey', serviceCategory: 'Painting',
  bookingType: 'instant', scheduledDate: new Date(), scheduledTime: 'ASAP', timeSlot: { start: 'Now', end: '4 hours' },
  status: 'completed', paymentStatus: 'success', paymentMethod: 'cash', finalAmount: 149, totalAmount: 149, basePrice: 149,
  address: { addressLine1: 'x', city: 'Indore', state: 'MP', pincode: '452001' }, ...extra
});

test('a completed painting survey whose painting is not done shows as in progress and can be cancelled', async () => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'Painter', phone: ph(), approvalStatus: 'approved', isActive: true });
  const booking = await mkBooking(user, vendor, 'DM-PAINT1', { isConsultation: true });
  const cons = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, bookingId: booking._id, status: 'QUOTE_ACCEPTED', propertyType: '2BHK', address: { fullAddress: 'x' } });
  const quote = await PaintingQuotation.create({ consultationId: cons._id, customerId: user._id, vendorId: vendor._id, status: 'ADMIN_APPROVED' });
  cons.quotationId = quote._id; await cons.save();
  const job = await PaintingJob.create({ consultationId: cons._id, quotationId: quote._id, userId: user._id, vendorId: vendor._id, bookingId: booking._id, status: 'IN_PROGRESS' }).catch((e) => { console.log('JOB-CREATE-FAIL', e.message); return null; });

  const details = res();
  await getBookingById({ params: { id: String(booking._id) }, user: { role: 'SUPER_ADMIN' } }, details);
  assert.strictEqual(details.body.data.status, 'completed');
  assert.strictEqual(details.body.data.paintingWorkPending, true, 'the painting is not done, so the screen can say so');

  const out = res();
  await cancelBooking({ params: { id: String(booking._id) }, body: { cancellationReason: 'Customer not going ahead' }, user: { role: 'SUPER_ADMIN', id: new mongoose.Types.ObjectId() }, app: { get: () => null } }, out);
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  assert.strictEqual((await Booking.findById(booking._id)).status, 'cancelled');
  assert.strictEqual((await PaintingConsultation.findById(cons._id)).status, 'QUOTE_DECLINED');
  if (job) assert.strictEqual((await PaintingJob.findOne({ consultationId: cons._id })).status, 'CANCELLED');
});

test('a completed painting job, or an ordinary completed booking, still cannot be cancelled', async () => {
  const user = await User.create({ name: 'Cust2', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'Painter2', phone: ph(), approvalStatus: 'approved', isActive: true });
  const normal = await mkBooking(user, vendor, 'DM-NORMAL1', { serviceName: 'Fan repair', serviceCategory: 'Electrician' });
  const r1 = res();
  await cancelBooking({ params: { id: String(normal._id) }, body: {}, user: { role: 'SUPER_ADMIN' }, app: { get: () => null } }, r1);
  assert.strictEqual(r1.statusCode, 400);

  const booking = await mkBooking(user, vendor, 'DM-PAINT2', { isConsultation: true });
  const cons = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, bookingId: booking._id, status: 'QUOTE_ACCEPTED', propertyType: '2BHK', address: { fullAddress: 'x' } });
  const quote = await PaintingQuotation.create({ consultationId: cons._id, customerId: user._id, vendorId: vendor._id, status: 'ADMIN_APPROVED' });
  const job = await PaintingJob.create({ consultationId: cons._id, quotationId: quote._id, userId: user._id, vendorId: vendor._id, bookingId: booking._id, status: 'COMPLETED' }).catch((e) => { console.log('JOB-CREATE-FAIL', e.message); return null; });
  if (job) {
    const r2 = res();
    await cancelBooking({ params: { id: String(booking._id) }, body: {}, user: { role: 'SUPER_ADMIN' }, app: { get: () => null } }, r2);
    assert.strictEqual(r2.statusCode, 400, 'the painting work is finished: the booking is really complete');
  }
});

test('a painting job whose booking was cancelled by any path is cancelled for the customer too', async () => {
  const jobs = require('../controllers/paintingJobController');
  const user = await User.create({ name: 'Cust3', phone: ph(), isActive: true });
  const vendor = await Vendor.create({ name: 'Painter3', phone: ph(), approvalStatus: 'approved', isActive: true });
  const booking = await mkBooking(user, vendor, 'DM-PAINT3', { isConsultation: true });
  const cons = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, bookingId: booking._id, status: 'QUOTE_ACCEPTED', propertyType: '2BHK', address: { fullAddress: 'x' } });
  const quote = await PaintingQuotation.create({ consultationId: cons._id, customerId: user._id, vendorId: vendor._id, status: 'UNDER_REVIEW' });
  const job = await PaintingJob.create({ consultationId: cons._id, quotationId: quote._id, userId: user._id, bookingId: booking._id, status: 'ADVANCE_PENDING', totalAmount: 6048, advance: { amount: 1210, status: 'pending' } });
  await Booking.updateOne({ _id: booking._id }, { $set: { status: 'cancelled' } }); // cancelled somewhere else, nobody touched the job

  const out = res();
  await jobs.userList({ user: { id: user._id } }, out);
  assert.strictEqual(out.body.data.find((j) => String(j._id) === String(job._id)).status, 'CANCELLED', 'no more "pay the advance" for a cancelled booking');
  assert.strictEqual((await PaintingJob.findById(job._id)).status, 'CANCELLED');
  assert.strictEqual((await PaintingConsultation.findById(cons._id)).status, 'QUOTE_DECLINED');
});
