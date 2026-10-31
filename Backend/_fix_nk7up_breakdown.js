// Follow-up to _fix_nk7up.js: booking.taxBreakdown (stored at completion) still carried the old
// ₹400-payout split. Rebuild its vendor/admin figures from the corrected VendorBill.
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const Booking = require('./models/Booking');
  const VendorBill = require('./models/VendorBill');
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

  const booking = await Booking.findOne({ bookingNumber: 'DM-NK7UP' });
  const bill = await VendorBill.findOne({ bookingId: booking._id });
  const line = bill.services.find((s) => s.isOriginal);
  if (line.vendorPayoutBase !== 2048 || bill.vendorTotalEarning !== 1950.48) throw new Error('Bill is not the corrected one; aborting.');

  const tb = JSON.parse(JSON.stringify(booking.taxBreakdown || {}));
  const vendorTax = r2(bill.vendorServiceSgst + bill.vendorServiceCgst);
  const service = {
    ...(tb.vendor?.service || {}),
    base: line.vendorPayoutBase,
    taxableBase: r2(line.vendorPayoutBase - vendorTax),
    sgst: bill.vendorServiceSgst,
    cgst: bill.vendorServiceCgst,
    platformCommission: bill.platformCommissionAmount || 0,
    levelCommission: bill.levelCommissionAmount || 0,
    net: bill.vendorServiceEarning
  };
  tb.vendor = {
    ...(tb.vendor || {}),
    service,
    totals: { ...service },
    taxPaid: vendorTax,
    commissionPaid: r2((bill.platformCommissionAmount || 0) + (bill.levelCommissionAmount || 0)),
    netPayout: bill.vendorTotalEarning
  };
  tb.admin = {
    ...(tb.admin || {}),
    marginGross: bill.adminMarginGross,
    gstOnMargin: bill.adminMarginGst,
    marginNet: bill.adminMarginNet,
    taxPaid: bill.adminMarginGst,
    taxCollectedFromVendor: vendorTax
  };
  tb.totalTax = r2(vendorTax + bill.adminMarginGst);
  tb.correctedAt = new Date();

  booking.taxBreakdown = tb;
  booking.markModified('taxBreakdown');
  await booking.save();
  console.log('taxBreakdown updated', JSON.stringify({ vendor: tb.vendor.service, admin: tb.admin, totalTax: tb.totalTax }));
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error('ERROR', e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
