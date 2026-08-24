require('dotenv').config();
const mongoose = require('mongoose');
const Booking = require('./models/Booking');

(async () => {
  const connectStart = Date.now();
  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  console.log('DB connect took', Date.now() - connectStart, 'ms');

  const id = '6a898bf1ffe681d259741eeb';
  const t0 = Date.now();
  const exists = await Booking.exists({ _id: id });
  console.log('exists check took', Date.now() - t0, 'ms, found:', !!exists);

  if (!exists) {
    console.log('That exact booking ID from the screenshot no longer exists (test data churn) — timing a real recent booking instead.');
  }
  const target = exists ? id : (await Booking.findOne().sort({ createdAt: -1 }).select('_id').lean())?._id;
  if (!target) { console.log('No booking at all to test against'); process.exit(0); }

  const t1 = Date.now();
  const booking = await Booking.findById(target)
    .populate('userId', 'name phone email addresses')
    .populate('vendorId', 'name businessName phone email address')
    .populate({
      path: 'serviceId',
      select: 'title description iconUrl images categoryId subCategoryId category subCategory visitingCharges basePrice tax',
      populate: [
        { path: 'subCategoryId', select: 'title name' },
        { path: 'categoryId', select: 'title name' }
      ]
    })
    .populate('categoryId', 'title name slug')
    .populate('subCategoryId', 'title name')
    .populate('workerId', 'name phone rating totalJobs completedJobs')
    .populate('vendorBillId');
  console.log('Full populated findById took', Date.now() - t1, 'ms');

  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
