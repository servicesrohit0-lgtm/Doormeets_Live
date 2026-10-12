// One-off correction for booking DM-NK7UP (multi-service booking whose vendor payout only counted
// the first service). DRY_RUN=1 only prints. Writes a JSON backup of every touched doc first.
require('dotenv').config();
const fs = require('fs');
const mongoose = require('mongoose');
const DRY = process.env.DRY_RUN === '1';
const BACKUP = process.env.BACKUP_PATH;

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const Booking = require('./models/Booking');
  const VendorBill = require('./models/VendorBill');
  const Transaction = require('./models/Transaction');
  const Invoice = require('./models/Invoice');
  const Vendor = require('./models/Vendor');
  const Settings = require('./models/Settings');
  const { resolveMultiServicePayout } = require('./utils/bookingPayout');
  const { settleServiceLine, pickLevelCommission, foldCommissionIntoMargin } = require('./utils/vendorBillSettlement');
  const { calculateInclusiveGST, calculateGST } = require('./utils/gstCalculator');
  const { getVendorTaxPercents } = require('./services/commissionService');
  const invoiceConfig = require('./config/invoiceConfig');
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

  const booking = await Booking.findOne({ bookingNumber: 'DM-NK7UP' });
  const bill = await VendorBill.findOne({ bookingId: booking._id });
  const txs = await Transaction.find({ bookingId: booking._id, type: { $in: ['cash_collection', 'earnings_credit'] } });
  const invoices = await Invoice.find({ bookingId: booking._id });
  const vendor = await Vendor.findById(booking.vendorId).select('wallet currentLevel vendorType');
  const settings = await Settings.findOne({ type: 'global' });

  // ── compute (same cascade as vendorBillController#createOrUpdateBill) ──
  const multi = await resolveMultiServicePayout(booking, {
    splitPct: settings.servicePayoutPercentage ?? 70,
    gstPct: settings.serviceGstPercentage ?? 18
  });
  const pricing = multi.pricing;
  const { sgstPct, cgstPct } = getVendorTaxPercents(vendor.vendorType, settings);
  const globalLevel = pickLevelCommission({
    l1Commission: settings.commissionRates?.level1 ?? 10,
    l2Commission: settings.commissionRates?.level2 ?? 15,
    l3Commission: settings.commissionRates?.level3 ?? 20
  }, vendor.currentLevel || 'L3', 0);
  const levelCommPct = Number(pickLevelCommission(pricing, vendor.currentLevel || 'L3', globalLevel));
  const platformCommPct = Number(pricing.platformCommission ?? settings.commissionPercentage ?? 0);
  const gstPct = Number(pricing.gstPercentage ?? settings.serviceGstPercentage ?? 18);
  const gstIncluded = pricing.gstIncluded !== false;
  const itemTotal = r2(bill.originalServiceBase + bill.originalGST);

  const settle = (base) => {
    const s = settleServiceLine({ itemTotal, vendorPayoutBase: base, gstPct, gstIncluded, sgstPct, cgstPct, platformCommPct, levelCommPct });
    const mt = calculateInclusiveGST(s.adminMarginGross, gstPct);
    let margin = {
      gross: s.adminMarginGross,
      gst: gstIncluded ? mt.totalGST : r2(s.adminMarginGross * gstPct / 100),
      net: gstIncluded ? mt.baseAmount : s.adminMarginGross
    };
    margin = foldCommissionIntoMargin(margin, s.platformCommissionAmount + s.levelCommissionAmount);
    const vendorTotal = r2(s.vendorEarning + (bill.vendorPartsEarning || 0));
    return { ...s, margin, vendorTotal, companyRevenue: r2(bill.grandTotal - vendorTotal) };
  };

  // The recomputation must reproduce the stored bill from its stored payout, else abort.
  const check = settle(bill.services[0].vendorPayoutBase);
  console.log('SANITY (old payout', bill.services[0].vendorPayoutBase, ') ->', check.vendorTotal, check.companyRevenue, JSON.stringify(check.margin),
    '| stored bill', bill.vendorTotalEarning, bill.companyRevenue, bill.adminMarginGross, bill.adminMarginGst, bill.adminMarginNet);
  if (check.vendorTotal !== bill.vendorTotalEarning || check.companyRevenue !== bill.companyRevenue || check.margin.gross !== bill.adminMarginGross || check.margin.gst !== bill.adminMarginGst) {
    throw new Error('Sanity check failed: recomputation does not reproduce the stored bill; aborting.');
  }

  const nu = settle(multi.totalPayoutBase);
  const oldVendor = bill.vendorTotalEarning;
  const duesDelta = r2(oldVendor - nu.vendorTotal); // dues go DOWN by what the vendor was under-paid
  const cashCollected = r2(booking.finalAmount);
  const newAdminDue = r2(cashCollected - nu.vendorTotal);
  const cashTx = txs.find((t) => t.type === 'cash_collection');
  const earnTx = txs.find((t) => t.type === 'earnings_credit');
  const venGst = calculateGST(nu.vendorTotal, invoiceConfig.vendorGSTPercent);
  const pltGst = calculateGST(nu.companyRevenue, invoiceConfig.platformGSTPercent);

  console.log('PAYOUT groups', JSON.stringify(multi.groups));
  console.log('payout base', bill.services[0].vendorPayoutBase, '->', multi.totalPayoutBase);
  console.log('vendor earning', oldVendor, '->', nu.vendorTotal, '| company revenue', bill.companyRevenue, '->', nu.companyRevenue);
  console.log('admin margin', JSON.stringify({ gross: bill.adminMarginGross, gst: bill.adminMarginGst, net: bill.adminMarginNet }), '->', JSON.stringify(nu.margin));
  console.log('vendor sgst/cgst', bill.vendorServiceSgst, bill.vendorServiceCgst, '->', nu.sgstAmount, nu.cgstAmount);
  console.log('cash admin due tx', cashTx?.amount, '->', newAdminDue, '| earnings tx', earnTx?.amount, '->', nu.vendorTotal);
  console.log('vendor wallet dues', vendor.wallet.dues, '->', r2(vendor.wallet.dues + duesDelta));
  console.log('VEN invoice', JSON.stringify(venGst));
  console.log('PLT invoice', JSON.stringify(pltGst));

  if (DRY) { await mongoose.disconnect(); return; }

  // ── backup ──
  fs.writeFileSync(BACKUP, JSON.stringify({
    at: new Date(),
    booking: booking.toObject(),
    bill: bill.toObject(),
    transactions: txs.map((t) => t.toObject()),
    invoices: invoices.map((i) => i.toObject()),
    vendorWallet: vendor.wallet
  }, null, 2));
  console.log('backup written', BACKUP);

  // ── apply ──
  const line = bill.services.find((s) => s.isOriginal);
  line.vendorPayoutBase = multi.totalPayoutBase;
  line.vendorEarning = nu.vendorEarning;
  line.adminMarginGross = nu.adminMarginGross;
  bill.vendorServiceEarning = nu.vendorEarning;
  bill.vendorTotalEarning = nu.vendorTotal;
  bill.companyRevenue = nu.companyRevenue;
  bill.vendorServiceSgst = nu.sgstAmount;
  bill.vendorServiceCgst = nu.cgstAmount;
  bill.platformCommissionAmount = nu.platformCommissionAmount;
  bill.levelCommissionAmount = nu.levelCommissionAmount;
  bill.adminMarginGross = nu.margin.gross;
  bill.adminMarginGst = nu.margin.gst;
  bill.adminMarginNet = nu.margin.net;
  bill.markModified('services');
  await bill.save();

  booking.vendorShare = nu.vendorTotal;
  booking.adminCommission = nu.companyRevenue;
  booking.platformCommission = nu.margin.net;
  booking.platformProfit = nu.margin.net; // no promo / voucher / loyalty on this booking
  await booking.save();

  cashTx.amount = newAdminDue;
  cashTx.description = `COD Admin Due of ₹${newAdminDue} recorded for booking #${booking.bookingNumber} (Cash collected: ₹${cashCollected}, Vendor Profit: ₹${nu.vendorTotal})`;
  cashTx.metadata = {
    ...(cashTx.metadata || {}),
    adminCommission: nu.companyRevenue,
    adminMarginGross: nu.margin.gross,
    adminMarginGst: nu.margin.gst,
    adminMarginNet: nu.margin.net,
    vendorShare: nu.vendorTotal,
    adminDue: newAdminDue,
    correctedAt: new Date(),
    correctionNote: 'Vendor payout recomputed for every service in the booking (multi-service payout fix)'
  };
  cashTx.markModified('metadata');
  await cashTx.save();

  earnTx.amount = nu.vendorTotal;
  earnTx.description = `Cash earnings ₹${nu.vendorTotal} for booking #${booking.bookingNumber} (collected in cash, not added to wallet)`;
  earnTx.metadata = { ...(earnTx.metadata || {}), vendorShare: nu.vendorTotal, correctedAt: new Date() };
  earnTx.markModified('metadata');
  await earnTx.save();

  await Vendor.updateOne({ _id: vendor._id }, { $inc: { 'wallet.dues': duesDelta } });

  for (const inv of invoices) {
    const g = inv.type === 'vendor_service' ? venGst : inv.type === 'platform_fee' ? pltGst : null;
    if (!g) continue;
    Object.assign(inv, { baseAmount: g.baseAmount, gstPercent: g.gstPercent, cgst: g.cgst, sgst: g.sgst, igst: g.igst, totalGST: g.totalGST, totalAmount: g.totalAmount });
    await inv.save();
  }
  console.log('APPLIED');
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error('ERROR', e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
