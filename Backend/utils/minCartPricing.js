/**
 * Category-wise minimum-cart charge (Category.minCartAmount / minCartServiceCharge).
 *
 * A category can require a minimum cart value. A cart below it is still bookable — never
 * blocked, and the item/service itself is never topped up to the minimum. The customer simply
 * pays their actual cart total plus a flat `serviceCharge` on top. A cart that already meets the
 * minimum is billed at its own actual total, with no service charge.
 *
 * Pulled out of userBookingController.createBooking so it can be unit tested in isolation,
 * the same way commissionService's pure functions are.
 */
const calculateMinCartCharge = ({ cartTotal, minCartAmount, minCartServiceCharge }) => {
  const amount = Number(minCartAmount) || 0;
  // A negative/garbage cart total isn't a real state — clamp to 0 rather than trust it.
  const total = Math.max(0, Number(cartTotal) || 0);

  const applies = amount > 0 && total < amount;

  return {
    applies,
    serviceCharge: applies ? (Number(minCartServiceCharge) || 0) : 0
  };
};

/**
 * Splits a category's minCartServiceCharge between admin and vendor, and applies tax to each
 * share independently — admin's share gets platform GST (Settings.serviceGstPercentage, treated
 * as GST-inclusive, same convention as adminMarginGst/adminMarginNet in commissionService.js);
 * vendor's share gets their own registration-type tax (Settings.vendorTaxRatesByType, split
 * 50/50 into SGST/CGST, same as every other vendor payout in this system).
 *
 * adminShareConfigured/vendorShareConfigured are the booking's SNAPSHOTTED shares
 * (Booking.minCartServiceChargeAdminShare/VendorShare) — never re-read from Category at
 * completion time, so a later admin edit to the split can't change an already-placed booking.
 *
 * Deliberately does NOT run the vendor's share through commissionService's platform-commission /
 * level-commission deduction pipeline (applyVendorDeductions) — admin already reserved their own
 * share directly via adminShareConfigured, so taking a further cut out of the vendor's share here
 * would double-charge the same money twice.
 */
const calculateServiceChargeSplit = ({ adminShareConfigured, vendorShareConfigured, vendorType, settings }) => {
  const { splitMarginGst, getVendorTaxPercents } = require('../services/commissionService');
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

  const adminShare = r2(adminShareConfigured);
  const vendorShare = r2(vendorShareConfigured);

  const gstPct = settings?.serviceGstPercentage ?? 18;
  const { gst: adminGst, net: adminNet } = splitMarginGst(adminShare, gstPct, true);

  const { sgstPct, cgstPct } = getVendorTaxPercents(vendorType, settings);
  const vendorSgst = r2(vendorShare * sgstPct / 100);
  const vendorCgst = r2(vendorShare * cgstPct / 100);
  const vendorNet = r2(vendorShare - vendorSgst - vendorCgst);

  return {
    adminShareConfigured: adminShare,
    vendorShareConfigured: vendorShare,
    adminGst,
    adminNet,
    vendorSgst,
    vendorCgst,
    vendorNet
  };
};

module.exports = { calculateMinCartCharge, calculateServiceChargeSplit };
