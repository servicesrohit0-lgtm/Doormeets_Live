const PricingConfig = require('../models/PricingConfig');
const Service = require('../models/Service');
const Settings = require('../models/Settings');

// MINUTE_BASED live service timer: shared maths used by the vendor start/end endpoints and by
// completeSelfJob (which folds the extra time into the bill), so the extra-time charge the vendor
// sees, what the customer is billed and what the vendor is paid can never disagree.
//
// Money model (all from the service's Price Matrix row — no new prices to configure):
//   customer: booked duration is already in the booking price (minimum price + "Extra ₹/10 min"
//             per extra 10 minutes at booking time). Time beyond the BOOKED minutes is billed per
//             started 10-minute block at that same "Extra ₹/10 min" (row.pricePerMinute).
//   vendor:   "Vendor payout extra ₹/10 min" (row.vendorPayoutExtra) per billed block, on top of
//             the base payout; it then goes through the normal vendor tax/commission cascade.

const BLOCK_SECONDS = 600; // 10 minutes

// "60 Minutes" / "45" → 60 / 45. Read off the booked line the cart stamped (card.duration, or the
// "Duration" dynamic field).
const parseBookedMinutes = (booking) => {
  const items = Array.isArray(booking?.bookedItems) ? booking.bookedItems : [];
  for (const item of items) {
    const candidates = [item?.card?.duration, item?.duration];
    for (const f of item?.dynamicFields || []) {
      if (/duration/i.test(f?.name || '') || /duration/i.test(f?.label || '')) candidates.push(f.value);
    }
    for (const c of candidates) {
      const m = String(c ?? '').match(/(\d+)/);
      if (m && Number(m[1]) > 0) return Number(m[1]);
    }
  }
  return null;
};

const isMinuteBooking = async (booking) => {
  if (!booking?.serviceId) return false;
  const svc = await Service.findById(booking.serviceId).select('serviceType').lean();
  return svc?.serviceType === 'minute_base';
};

// The base Price Matrix row that priced this booking (zone-aware, same resolver every payout uses).
const resolveRow = async (booking) => {
  const { resolvePricingRow } = require('../utils/pricingResolver');
  const pricings = await PricingConfig.find({ serviceId: booking.serviceId, isActive: { $ne: false } });
  return resolvePricingRow(pricings, booking);
};

// Pure calculation for `elapsedSeconds` of work against the booked minutes.
const computeExtra = ({ bookedMinutes, elapsedSeconds, ratePer10, vendorRatePer10 }) => {
  const extraSeconds = Math.max(0, Math.floor(elapsedSeconds) - bookedMinutes * 60);
  const extraBlocks = extraSeconds > 0 ? Math.ceil(extraSeconds / BLOCK_SECONDS) : 0;
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
  return {
    extraBlocks,
    extraMinutes: extraBlocks * 10,
    extraCharge: r2(extraBlocks * (Number(ratePer10) || 0)),
    extraVendorPayout: r2(extraBlocks * (Number(vendorRatePer10) || 0))
  };
};

/**
 * The bill line for the timer's extra time, or null when there is none. Built ONLY from the
 * server-side timer on the booking — a client can never supply or alter it.
 *
 * `inclusive` picks the price convention of the caller:
 *   true  → `price` is the GST-inclusive customer amount (what foldTimerExtraIntoBill bills)
 *   false → `price` is the pre-GST base, for a caller that adds GST on top
 */
const buildTimerExtraItem = async (booking, { inclusive }) => {
  const t = booking?.minuteTimer;
  if (!t || !t.endedAt || !(t.extraCharge > 0)) return null;
  const settings = await Settings.findOne({ type: 'global' }).select('serviceGstPercentage').lean();
  const gstPct = settings?.serviceGstPercentage ?? 18;
  const charge = Number(t.extraCharge) || 0;
  // gstIncluded:false rows quote the rate before GST; included rows already contain it.
  const inclusiveTotal = t.gstIncluded === false ? charge * (1 + gstPct / 100) : charge;
  const price = inclusive ? inclusiveTotal : inclusiveTotal / (1 + gstPct / 100);
  return {
    name: `Extra time (${t.extraMinutes} min)`,
    price: parseFloat(price.toFixed(2)),
    quantity: 1,
    isTimerExtra: true,
    vendorPayoutBaseOverride: Number(t.extraVendorPayout) || 0
  };
};

/**
 * Adds the timer's extra time to a VendorBill as an ordinary add-on line (isOriginal:false), settled
 * through the SAME cascade every other add-on uses (settleServiceLine: vendor SGST/CGST, platform
 * commission, level commission, admin margin) with the vendor's payout base set to the frozen
 * "vendor payout extra ₹/10 min" × billed blocks. Works on a bill however it was created (work-done
 * screen or the Add Services screen) and is idempotent: a bill that already carries the line is left
 * alone. Mirrors cashCollectionController.confirmCashCollection's extra-item fold.
 *
 * @returns {Promise<{folded: boolean}>}
 */
const foldTimerExtraIntoBill = async (bill, booking) => {
  const t = booking?.minuteTimer;
  if (!bill || !t || !t.endedAt || !(t.extraCharge > 0)) return { folded: false };
  if ((bill.services || []).some((sv) => sv.isOriginal === false && /^Extra time \(/.test(sv.name || ''))) return { folded: false };

  const Vendor = require('../models/Vendor');
  const { settleServiceLine, pickLevelCommission } = require('../utils/vendorBillSettlement');
  const { getVendorTaxPercents } = require('./commissionService');
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

  const item = await buildTimerExtraItem(booking, { inclusive: true });
  if (!item) return { folded: false };

  const settings = await Settings.findOne({ type: 'global' });
  const serviceGstPct = settings?.serviceGstPercentage ?? 18;
  const globalPlatformCommPct = settings?.commissionPercentage ?? 0;
  const globalLevelDefaults = {
    l1Commission: settings?.commissionRates?.level1 ?? 10,
    l2Commission: settings?.commissionRates?.level2 ?? 15,
    l3Commission: settings?.commissionRates?.level3 ?? 20
  };
  const vendorDoc = await Vendor.findById(bill.vendorId).select('currentLevel vendorType').lean();
  const globalLevelCommPct = pickLevelCommission(globalLevelDefaults, vendorDoc?.currentLevel || 'L3', 0);
  const { sgstPct, cgstPct } = getVendorTaxPercents(vendorDoc?.vendorType, settings);

  // Same GST/base convention as the other add-on paths (gst taken as serviceGstPct of the total).
  const totalInclusive = r2(item.price * item.quantity);
  const gst = r2(totalInclusive * (serviceGstPct / 100));
  const base = r2(totalInclusive - gst);
  const vendorPayoutBase = r2(item.vendorPayoutBaseOverride);

  const settlement = settleServiceLine({
    itemTotal: totalInclusive,
    vendorPayoutBase,
    gstPct: serviceGstPct,
    gstIncluded: true,
    sgstPct,
    cgstPct,
    platformCommPct: globalPlatformCommPct,
    levelCommPct: globalLevelCommPct
  });

  bill.services.push({
    name: item.name,
    price: base,
    gstPercentage: serviceGstPct,
    quantity: 1,
    gstAmount: gst,
    total: totalInclusive,
    isOriginal: false,
    vendorPayoutBase,
    vendorEarning: settlement.vendorEarning,
    adminMarginGross: settlement.adminMarginGross
  });

  bill.vendorServiceBase = r2((bill.vendorServiceBase || 0) + base);
  bill.vendorServiceGST = r2((bill.vendorServiceGST || 0) + gst);
  bill.totalServiceBase = r2((bill.totalServiceBase || 0) + base);
  bill.totalGST = r2((bill.totalGST || 0) + gst);
  bill.vendorServiceEarning = r2((bill.vendorServiceEarning || 0) + settlement.vendorEarning);
  bill.vendorServiceSgst = r2((bill.vendorServiceSgst || 0) + settlement.sgstAmount);
  bill.vendorServiceCgst = r2((bill.vendorServiceCgst || 0) + settlement.cgstAmount);
  bill.platformCommissionAmount = r2((bill.platformCommissionAmount || 0) + settlement.platformCommissionAmount);
  bill.levelCommissionAmount = r2((bill.levelCommissionAmount || 0) + settlement.levelCommissionAmount);
  // Bills that fold commission into admin's margin (GST-free) keep doing so for this line.
  const lineCommission = bill.adminMarginIncludesCommission
    ? r2((settlement.platformCommissionAmount || 0) + (settlement.levelCommissionAmount || 0))
    : 0;
  bill.adminMarginGross = r2((bill.adminMarginGross || 0) + settlement.adminMarginGross + lineCommission);
  bill.adminMarginGst = r2((bill.adminMarginGst || 0) + settlement.adminMarginGst);
  bill.adminMarginNet = r2((bill.adminMarginNet || 0) + settlement.adminMarginNet + lineCommission);
  bill.totalAddonCharge = r2((bill.totalAddonCharge || 0) + totalInclusive);
  bill.grandTotal = r2((bill.grandTotal || 0) + totalInclusive);
  bill.vendorTotalEarning = r2((bill.vendorTotalEarning || 0) + settlement.vendorEarning);
  bill.companyRevenue = r2(bill.grandTotal - bill.vendorTotalEarning);
  bill.markModified('services');
  await bill.save();
  return { folded: true };
};

// A minute-based job can't be billed until its timer has been ended (extra time isn't known before).
// Resolves to an error message, or null when it is fine to proceed.
const timerBlocksBilling = async (booking) => {
  if (!(await isMinuteBooking(booking))) return null;
  const t = booking.minuteTimer;
  if (!t || !t.startedAt) return 'Start the service timer first, then end it when the work is finished.';
  if (!t.endedAt) return 'End the service timer before completing the work.';
  return null;
};

module.exports = {
  BLOCK_SECONDS,
  parseBookedMinutes,
  isMinuteBooking,
  resolveRow,
  computeExtra,
  buildTimerExtraItem,
  foldTimerExtraIntoBill,
  timerBlocksBilling
};
