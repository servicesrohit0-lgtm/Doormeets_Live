/**
 * One-off data fix: "Always 24*7" (9109599487) is correctly zone-assigned to Dewas, online,
 * and mapped to "test category", but was never mapped to its "test sc" sub-category — which is
 * why bookings for that specific service (categoryId 6a7960749f9d1d7e2701b345, subCategoryId
 * 6a79609c9f9d1d7e2701b372) never notified them. This adds that one sub-category ID.
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const Vendor = require('../models/Vendor');

  const vendor = await Vendor.findByIdAndUpdate(
    '6a771be59f9d1d7e27010d94',
    { $addToSet: { subCategories: '6a79609c9f9d1d7e2701b372' } },
    { new: true }
  ).select('name businessName subCategories');

  if (!vendor) {
    console.log('Vendor not found.');
  } else {
    console.log(`Updated ${vendor.businessName || vendor.name}.`);
    console.log('Has "test sc" now:', vendor.subCategories.includes('6a79609c9f9d1d7e2701b372'));
  }
  process.exit(0);
}

run().catch(err => { console.error(err); process.exit(1); });
