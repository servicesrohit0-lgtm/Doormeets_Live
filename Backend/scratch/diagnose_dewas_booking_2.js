/**
 * Deeper dive on the specific booking BK1786426286000KFK79 — it resolved to the Dewas zone
 * correctly, but ended up with 0 potentialVendors even though "Always 24*7" (9109599487) is
 * online, available, category-matched, and assigned to the Dewas zone. Reproduce the exact
 * production matching pipeline step by step to find which filter drops the vendor.
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const Booking = require('../models/Booking');
  const Vendor = require('../models/Vendor');
  const Category = require('../models/Category');
  const Service = require('../models/Service');
  const { findNearbyVendors } = require('../services/locationService');

  const booking = await Booking.findOne({ bookingNumber: 'BK1786426286000KFK79' }).lean();
  console.log('=== BOOKING ===');
  console.log(JSON.stringify({
    serviceId: booking.serviceId,
    categoryId: booking.categoryId,
    subCategoryId: booking.subCategoryId,
    brandName: booking.brandName,
    paymentMethod: booking.paymentMethod,
    scheduledDate: booking.scheduledDate,
    scheduledTime: booking.scheduledTime,
    timeSlot: booking.timeSlot,
    isConsultation: booking.isConsultation,
    zoneId: booking.zoneId,
    address: booking.address
  }, null, 2));

  const service = booking.serviceId ? await Service.findById(booking.serviceId).lean() : null;
  console.log('\n=== SERVICE ===');
  console.log(service ? JSON.stringify({ subCategoryId: service.subCategoryId, type: service.type }, null, 2) : 'Service not found (deleted?)');

  const category = booking.categoryId ? await Category.findById(booking.categoryId).lean() : null;
  console.log('\n=== CATEGORY ===');
  console.log(category ? JSON.stringify({ title: category.title, minWalletBalance: category.minWalletBalance }, null, 2) : 'Category not found');

  const vendor = await Vendor.findOne({ phone: '9109599487' }).lean();
  console.log('\n=== VENDOR (Always 24*7) ===');
  console.log(JSON.stringify({
    _id: vendor._id,
    categories: vendor.categories,
    subCategories: vendor.subCategories,
    brands: vendor.brands,
    zoneId: vendor.zoneId,
    zoneIds: vendor.zoneIds,
    approvalStatus: vendor.approvalStatus,
    isActive: vendor.isActive,
    isOnline: vendor.isOnline,
    availability: vendor.availability,
    'wallet.credits': vendor.wallet?.credits,
    'wallet.dues': vendor.wallet?.dues,
    'wallet.cashLimit': vendor.wallet?.cashLimit,
    address: vendor.address,
    location: vendor.location,
    geoLocation: vendor.geoLocation
  }, null, 2));

  // ── Reproduce Step 1: categoryMatchConditions + zoneMatchConditions ──
  const searchArray = [];
  if (category) {
    searchArray.push(new RegExp(`^${category.title.trim()}$`, 'i'));
    searchArray.push(category._id.toString());
  }
  const categoryMatchConditions = [
    { categories: { $in: searchArray } },
    { service: { $in: searchArray } }
  ];
  const zoneMatchConditions = [
    { zoneId: booking.zoneId },
    { zoneIds: booking.zoneId }
  ];
  const vendorQuery = { isActive: true, $and: [{ $or: categoryMatchConditions }, { $or: zoneMatchConditions }] };
  if (service && service.subCategoryId) {
    const SubCategory = require('../models/SubCategory');
    const subCatDoc = await SubCategory.findById(service.subCategoryId).select('title').lean();
    const subCatSearch = [service.subCategoryId.toString()];
    if (subCatDoc && subCatDoc.title) subCatSearch.push(subCatDoc.title);
    vendorQuery.subCategories = { $in: subCatSearch };
    console.log(`\nService has subCategoryId ${service.subCategoryId} (${subCatDoc?.title}) — vendor.subCategories must include one of: ${JSON.stringify(subCatSearch)}`);
    console.log(`Vendor's subCategories: ${JSON.stringify(vendor.subCategories)}`);
  }

  console.log('\n=== STEP 1: category + zone qualified vendors ===');
  console.log('Query:', JSON.stringify(vendorQuery));
  const qualified = await Vendor.find(vendorQuery).select('_id name businessName phone').lean();
  console.log(`Found ${qualified.length}:`, qualified.map(v => v.phone));
  console.log(`"Always 24*7" (9109599487) in this set: ${qualified.some(v => v.phone === '9109599487') ? '✅ YES' : '❌ NO'}`);

  // ── Reproduce Step 2: findNearbyVendors with the exact filters used at booking time ──
  const vendorFilters = {
    _id: { $in: qualified.map(v => v._id) },
    checkCashLimit: booking.paymentMethod === 'cash',
    scheduledDate: booking.scheduledDate,
    timeSlot: booking.timeSlot,
    scheduledTime: booking.scheduledTime,
    minWalletBalance: category?.minWalletBalance || 0
  };
  if (booking.isConsultation) vendorFilters.isConsultant = true;
  console.log('\n=== STEP 2: findNearbyVendors ===');
  console.log('Filters:', JSON.stringify(vendorFilters));
  const nearby = await findNearbyVendors({ lat: booking.address.lat, lng: booking.address.lng }, 10, vendorFilters);
  console.log(`Found ${nearby.length}:`, nearby.map(v => ({ phone: v.phone, distance: v.distance })));
  console.log(`"Always 24*7" (9109599487) in final result: ${nearby.some(v => v.phone === '9109599487') ? '✅ YES' : '❌ NO'}`);

  process.exit(0);
}

run().catch(err => {
  console.error('Script error:', err);
  process.exit(1);
});
