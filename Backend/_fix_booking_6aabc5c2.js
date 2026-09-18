// One-off data correction for booking 6aabc5c2b6487cb3e76c5c1b — the add-on line
// "Switch socket repair and replacement - Power switch (32 AMP)" was settled at the wrong
// vendorPayoutBase (₹95.2, the flat 90% fallback) instead of the PricingConfig-configured
// ₹103, because of the {...booking} spread bug in vendorBillController.js (now fixed).
// This script recomputes every downstream figure using the SAME settleServiceLine/
// buildTaxBreakdown math the controller uses, and corrects: VendorBill, Booking.taxBreakdown/
// vendorShare/adminCommission/platformCommission, the vendor's wallet, and the two Transaction
// ledger entries this booking's cash settlement created.
require('dotenv').config();
const mongoose = require('mongoose');
const Booking = require('./models/Booking');
const VendorBill = require('./models/VendorBill');
const Vendor = require('./models/Vendor');
const Transaction = require('./models/Transaction');
const { rupeesToCredits } = require('./utils/walletCreditHelper');

const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
const BOOKING_ID = '6aabc5c2b6487cb3e76c5c1b';

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const booking = await Booking.findById(BOOKING_ID);
  const bill = await VendorBill.findOne({ bookingId: BOOKING_ID });
  if (!booking || !bill) throw new Error('Booking or bill not found');

  // ── Sanity: make sure we're correcting the exact record we analyzed ──
  const addonLine = bill.services.find(s => !s.isOriginal);
  if (!addonLine || addonLine.vendorPayoutBase !== 95.2) {
    throw new Error(`Unexpected addon state — vendorPayoutBase=${addonLine && addonLine.vendorPayoutBase}, aborting.`);
  }

  console.log('BEFORE — bill.services[addon]:', { vendorPayoutBase: addonLine.vendorPayoutBase, vendorEarning: addonLine.vendorEarning, adminMarginGross: addonLine.adminMarginGross });
  console.log('BEFORE — bill aggregate:', { vendorTotalEarning: bill.vendorTotalEarning, companyRevenue: bill.companyRevenue, adminMarginGross: bill.adminMarginGross });

  // ── Corrected addon line ──
  addonLine.vendorPayoutBase = 103;
  addonLine.vendorEarning = 93.42;
  addonLine.adminMarginGross = 26;

  // ── Corrected bill aggregates ──
  bill.vendorServiceEarning = 224.94;
  bill.vendorTotalEarning = 224.94;
  bill.companyRevenue = 172.06;
  bill.vendorServiceSgst = 5.9;
  bill.vendorServiceCgst = 5.9;
  bill.levelCommissionAmount = 11.26;
  bill.adminMarginGross = 149;
  bill.adminMarginGst = 22.74;
  bill.adminMarginNet = 126.26;
  bill.markModified('services');
  await bill.save();

  // ── Corrected booking fields ──
  booking.vendorShare = 224.94;
  booking.adminCommission = 172.06;
  booking.platformCommission = 126.26;

  const tb = booking.taxBreakdown;
  tb.vendor.service = { base: 158, taxableBase: 148.58, sgst: 4.71, cgst: 4.71, platformCommission: 0, levelCommission: 9, net: 179.58 };
  tb.vendor.totals = { base: 208, taxableBase: 196.2, sgst: 5.9, cgst: 5.9, platformCommission: 0, levelCommission: 11.26, net: 224.94 };
  tb.vendor.taxPaid = 11.8;
  tb.vendor.commissionPaid = 11.26;
  tb.vendor.netPayout = 224.94;
  tb.admin.marginGross = 149;
  tb.admin.gstOnMargin = 22.74;
  tb.admin.marginNet = 126.26;
  tb.admin.taxPaid = 22.74;
  tb.admin.commissionCollected = 11.26;
  tb.admin.taxCollectedFromVendor = 11.8;
  tb.totalTax = 34.54;
  booking.markModified('taxBreakdown');
  await booking.save();

  // ── Vendor wallet correction ──
  // Cash job: wallet.dues is what the vendor owes admin back (grossAmount - vendorShare).
  // vendorShare went UP by 7.08, so admin's due from this booking goes DOWN by 7.08, and the
  // vendor's own credited earnings go UP by 7.08.
  const deltaVendorEarning = r2(224.94 - 217.86); // 7.08
  const deltaCredits = await rupeesToCredits(deltaVendorEarning);
  const vendorBefore = await Vendor.findById(booking.vendorId).select('wallet').lean();
  console.log('BEFORE — vendor wallet:', vendorBefore.wallet);

  await Vendor.findByIdAndUpdate(booking.vendorId, {
    $inc: {
      'wallet.dues': -deltaVendorEarning,
      'wallet.credits': deltaCredits,
      'wallet.earnings': deltaVendorEarning
    }
  });

  // ── Transaction ledger correction — the two entries this booking's cash settlement wrote ──
  await Transaction.updateOne(
    { bookingId: BOOKING_ID, type: 'cash_collection' },
    {
      $set: {
        amount: 172.06,
        description: 'COD Admin Due of ₹172.06 recorded for booking #DM-4VAYS (Cash collected: ₹397, Vendor Profit: ₹224.94) [corrected: add-on vendor payout was underpaid due to a pricing-lookup bug]',
        'metadata.adminCommission': 172.06,
        'metadata.adminMarginGross': 149,
        'metadata.adminMarginGst': 22.74,
        'metadata.adminMarginNet': 126.26,
        'metadata.vendorShare': 224.94,
        'metadata.adminDue': 172.06
      }
    }
  );
  await Transaction.updateOne(
    { bookingId: BOOKING_ID, type: 'earnings_credit' },
    {
      $set: {
        amount: 224.94,
        description: 'Earnings ₹224.94 credited for booking #DM-4VAYS [corrected: add-on vendor payout was underpaid due to a pricing-lookup bug]',
        'metadata.vendorShare': 224.94
      }
    }
  );

  const billAfter = await VendorBill.findOne({ bookingId: BOOKING_ID }).lean();
  const vendorAfter = await Vendor.findById(booking.vendorId).select('wallet').lean();
  console.log('\nAFTER — bill.services[addon]:', billAfter.services.find(s => !s.isOriginal));
  console.log('AFTER — bill aggregate:', { vendorTotalEarning: billAfter.vendorTotalEarning, companyRevenue: billAfter.companyRevenue, adminMarginGross: billAfter.adminMarginGross });
  console.log('AFTER — vendor wallet:', vendorAfter.wallet);

  process.exit(0);
}

run().catch(e => { console.error('FAILED:', e); process.exit(1); });
