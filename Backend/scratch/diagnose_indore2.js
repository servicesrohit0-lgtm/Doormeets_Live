require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const Booking = require('../models/Booking');
  const Vendor = require('../models/Vendor');

  const b = await Booking.findOne({ bookingNumber: 'BK1786428349796T4LB0' }).lean();
  console.log('=== BK1786428349796T4LB0 (MCB Installation) FULL ===');
  console.log(JSON.stringify({
    status: b.status, cancelledAt: b.cancelledAt, cancelledBy: b.cancelledBy, cancellationReason: b.cancellationReason,
    vendorId: b.vendorId, notifiedVendors: b.notifiedVendors, potentialVendors: b.potentialVendors,
    categoryId: b.categoryId, serviceId: b.serviceId, subCategoryId: b.subCategoryId, zoneId: b.zoneId,
    paymentMethod: b.paymentMethod, finalAmount: b.finalAmount, createdAt: b.createdAt
  }, null, 2));

  console.log('\n=== ANY BOOKING CREATED AFTER 11:35:49 today ===');
  const after = await Booking.find({ createdAt: { $gt: new Date('2026-08-11T11:35:49+05:30') } }).sort({createdAt:1}).select('bookingNumber status createdAt serviceName').lean();
  console.log(after.length ? after : 'NONE — the Plug Replacement attempt never created a booking document at all.');

  console.log('\n=== Vendors assigned to Indore zone ===');
  const vendors = await Vendor.find({ $or: [{ zoneId: '6a7abb7b4e259e84bcdd8cc1' }, { zoneIds: '6a7abb7b4e259e84bcdd8cc1' }] })
    .select('name businessName phone approvalStatus isActive isOnline availability categories subCategories').lean();
  vendors.forEach(v => console.log(JSON.stringify({ name: v.businessName||v.name, phone: v.phone, approvalStatus: v.approvalStatus, isActive: v.isActive, isOnline: v.isOnline, availability: v.availability, categories: v.categories, subCategoriesCount: (v.subCategories||[]).length, hasElectricianSubcat: (v.subCategories||[]).includes('6a6ef0aab577f89b18e011cc') })));

  process.exit(0);
}
run().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
