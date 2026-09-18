require('dotenv').config();
const mongoose = require('mongoose');
const Booking = require('./models/Booking');
const Vendor = require('./models/Vendor');
const VendorBill = require('./models/VendorBill');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const booking = await Booking.findById('6aabc5c2b6487cb3e76c5c1b').lean();
  console.log(JSON.stringify({
    paymentMethod: booking.paymentMethod,
    paymentStatus: booking.paymentStatus,
    status: booking.status,
    finalAmount: booking.finalAmount,
    totalAmount: booking.totalAmount,
    vendorId: booking.vendorId,
    cashCollected: booking.cashCollected,
    vendorShare: booking.vendorShare,
    adminCommission: booking.adminCommission,
    platformCommission: booking.platformCommission,
  }, null, 2));

  const vendor = await Vendor.findById(booking.vendorId).select('wallet businessName currentLevel vendorType').lean();
  console.log('\nVENDOR WALLET:', JSON.stringify(vendor, null, 2));

  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
