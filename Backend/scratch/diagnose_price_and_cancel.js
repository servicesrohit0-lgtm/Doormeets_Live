require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const Booking = require('../models/Booking');
  const Service = require('../models/Service');
  const Category = require('../models/Category');
  const PricingConfig = require('../models/PricingConfig');
  const ServiceBrandPricing = require('../models/ServiceBrandPricing');

  // ── 1. Latest bookings for this category/service ──
  const category = await Category.findOne({ slug: 'test-category' }).lean();
  console.log('=== CATEGORY ===');
  console.log(category ? { id: category._id, title: category.title, slug: category.slug, zoneIds: category.zoneIds } : 'NOT FOUND by slug test-category');

  const catId = category?._id;
  const recentBookings = await Booking.find(catId ? { categoryId: catId } : { serviceCategory: /test category/i })
    .sort({ createdAt: -1 }).limit(5).lean();

  console.log('\n=== RECENT BOOKINGS FOR THIS CATEGORY ===');
  for (const b of recentBookings) {
    console.log(`\n${b.bookingNumber} | status=${b.status} | createdAt=${b.createdAt} | cancelledAt=${b.cancelledAt || '-'} | cancelledBy=${b.cancelledBy || '-'}`);
    console.log(`  cancellationReason: ${b.cancellationReason || '-'}`);
    console.log(`  expiresAt: ${b.expiresAt || '-'}  vendorId: ${b.vendorId || 'NULL'}  finalAmount: ${b.finalAmount}`);
    if (b.createdAt && b.cancelledAt) {
      console.log(`  time to cancel: ${Math.round((new Date(b.cancelledAt) - new Date(b.createdAt)) / 1000)}s`);
    }
  }

  // ── 2. Pricing for the service ──
  const services = await Service.find(catId ? { categoryId: catId } : {}).lean();
  console.log('\n\n=== SERVICES UNDER THIS CATEGORY ===');
  for (const svc of services) {
    console.log(`\nService: ${svc.title} (${svc._id})  serviceType=${svc.serviceType}  status=${svc.status}`);
    const pricingConfigs = await PricingConfig.find({ serviceId: svc._id }).lean();
    console.log(`  PricingConfig entries: ${pricingConfigs.length}`);
    pricingConfigs.forEach(p => console.log(`    zoneId=${p.zoneId || 'GLOBAL'} customerPrice=${p.customerPrice} isActive=${p.isActive}`));
    const sbp = await ServiceBrandPricing.find({ serviceId: svc._id }).lean();
    console.log(`  ServiceBrandPricing (legacy) entries: ${sbp.length}`);
    sbp.forEach(p => console.log(`    zoneId=${p.zoneId || 'GLOBAL'} finalCustomerPrice=${p.finalCustomerPrice} basePrice=${p.basePrice} isActive=${p.isActive}`));
  }

  process.exit(0);
}

run().catch(err => { console.error(err); process.exit(1); });
