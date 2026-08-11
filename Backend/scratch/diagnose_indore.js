require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const Zone = require('../models/Zone');
  const Booking = require('../models/Booking');
  const Category = require('../models/Category');
  const Service = require('../models/Service');
  const Vendor = require('../models/Vendor');

  console.log('=== ALL ZONES ===');
  const zones = await Zone.find().select('name isActive').lean();
  zones.forEach(z => console.log(`- ${z.name} (${z._id}) active=${z.isActive}`));

  console.log('\n=== MOST RECENT 5 BOOKINGS (any category) ===');
  const recent = await Booking.find().sort({ createdAt: -1 }).limit(5).select('bookingNumber status createdAt zoneId serviceName address.city address.lat address.lng').lean();
  recent.forEach(b => console.log(`${b.bookingNumber} | ${b.status} | ${b.createdAt} | zoneId=${b.zoneId || 'NULL'} | ${b.serviceName} | city=${b.address?.city} lat=${b.address?.lat} lng=${b.address?.lng}`));

  console.log('\n=== "Plug Replacement" SERVICE ===');
  const svc = await Service.findOne({ title: /plug replacement/i }).lean();
  console.log(svc ? { id: svc._id, categoryId: svc.categoryId, subCategoryId: svc.subCategoryId, status: svc.status, serviceType: svc.serviceType } : 'NOT FOUND');

  if (svc) {
    const cat = await Category.findById(svc.categoryId).lean();
    console.log('Category:', cat ? { title: cat.title, zoneIds: cat.zoneIds, status: cat.status, minWalletBalance: cat.minWalletBalance } : 'NOT FOUND');
  }

  process.exit(0);
}
run().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
