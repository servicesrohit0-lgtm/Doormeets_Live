const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'dbgstatus' });
  const Booking = require('./models/Booking');
  require('./models/Service'); require('./models/Zone'); require('./models/Category'); require('./models/Vendor');
  const { getAllBookings } = require('./controllers/bookingControllers/adminBookingController');
  const base = (status) => ({
    userId: new mongoose.Types.ObjectId(), serviceId: new mongoose.Types.ObjectId(),
    serviceName: 'x', serviceCategory: 'x', basePrice: 500,
    address: { addressLine1: 'a', city: 'c', state: 's', pincode: '1' },
    scheduledDate: new Date(), scheduledTime: '10', timeSlot: { start: '10', end: '11' },
    status, paymentStatus: 'success', finalAmount: 500, totalAmount: 500
  });
  await Booking.create(base('in_progress'));
  await Booking.create(base('journey_started'));
  await Booking.create(base('cancelled'));
  await Booking.create(base('completed'));

  const req = { query: { status: 'in_progress' }, user: { role: 'super_admin' } };
  const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await getAllBookings(req, res);
  console.log('statuses returned:', res.body.data.map(b => b.status));
  console.log('total:', res.body.pagination.total);
  await mongoose.disconnect(); await mongod.stop();
})();
