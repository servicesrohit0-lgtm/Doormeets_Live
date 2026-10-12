/**
 * Vendor payout BASE for a booking whose lines span several DIFFERENT services.
 *
 * The cart can put lines of different services (same category) into one booking — e.g.
 * "Fabric Headboard Cleaning" + "Other furniture" + "Fabric sofa cleaning" — but the booking stores
 * only one serviceId (the first line's). Every payout path used to price the whole booking from
 * that one service: its packages and its PricingConfig rows. The other services' lines matched
 * nothing, contributed 0 to the vendor payout, and their whole value became admin margin (booking
 * DM-NK7UP: customer paid ₹2,569 for 4 lines, the vendor was paid for 1).
 *
 * resolveMultiServicePayout prices each service's lines on their own — that service's package
 * payout, else its Price Matrix rows (same zone/variant precedence as everywhere else), else the
 * flat service-split % of what the customer paid for those lines — and sums them. For a booking
 * of ONE service it returns null, so callers keep their existing single-service logic unchanged.
 */
const PricingConfig = require('../models/PricingConfig');
const Service = require('../models/Service');
const { calculateTotalPackagePayout } = require('./acceptanceFeeHelper');
const {
  bookingServiceIds,
  isMultiServiceBooking,
  groupBookingByService,
  resolveSingleServicePayoutBase,
  serviceIdOf
} = require('./pricingResolver');

/** PricingConfig rows of every service the booking books. */
const loadBookingPricings = async (booking, { activeOnly = false } = {}) => {
  const ids = bookingServiceIds(booking);
  if (ids.length === 0) return [];
  return PricingConfig.find({ serviceId: { $in: ids }, ...(activeOnly ? { isActive: { $ne: false } } : {}) }).lean();
};

/** What the customer paid for these lines (card prices are GST-inclusive). */
const linesCustomerValue = (items) =>
  (items || []).reduce((sum, it) => sum + (Number(it?.card?.price) || 0) * (Number(it?.quantity) || 1), 0);

/**
 * @param {Object} booking - needs serviceId, bookedItems, zoneId, brandId
 * @param {Object} opts
 *   activeOnly  only use active PricingConfig rows (the completion engine does; bill/accept don't)
 *   splitPct    service payout % for lines of a service that has no package/Price Matrix payout
 *   gstPct      service GST % (to take GST out of the customer price before the split)
 * @returns {Promise<null | { totalPayoutBase: number, pricing: Object|null, groups: Array }>}
 *   null for a single-service booking. pricing: the booking's own service's row when it has one,
 *   else the first matched row — callers take GST/commission rates from it, as before.
 */
const resolveMultiServicePayout = async (booking, { activeOnly = false, splitPct, gstPct } = {}) => {
  if (!booking || !isMultiServiceBooking(booking)) return null;

  let split = splitPct;
  let gst = gstPct;
  if (split === undefined || gst === undefined) {
    const Settings = require('../models/Settings');
    const settings = await Settings.findOne({ type: 'global' }).select('servicePayoutPercentage serviceGstPercentage').lean();
    if (split === undefined) split = settings?.servicePayoutPercentage ?? 70;
    if (gst === undefined) gst = settings?.serviceGstPercentage ?? 18;
  }

  const ids = bookingServiceIds(booking);
  const [pricings, services] = await Promise.all([
    loadBookingPricings(booking, { activeOnly }),
    Service.find({ _id: { $in: ids } }).select('packages').lean()
  ]);
  const serviceById = new Map(services.map((s) => [String(s._id), s]));

  let total = 0;
  let mainPricing = null;
  let firstPricing = null;
  const groups = [];

  for (const group of groupBookingByService(booking)) {
    const items = group.booking.bookedItems;
    let payout = 0;
    let source = 'none';

    const packagePayout = calculateTotalPackagePayout(serviceById.get(group.serviceId), items);
    if (packagePayout > 0) {
      payout = packagePayout;
      source = 'package';
    } else {
      const rows = pricings.filter((p) => serviceIdOf(p.serviceId) === group.serviceId);
      const resolved = resolveSingleServicePayoutBase(rows, group.booking);
      if (resolved.pricing) {
        payout = resolved.totalPayoutBase;
        source = 'pricing';
        if (group.isMain && !mainPricing) mainPricing = resolved.pricing;
        if (!firstPricing) firstPricing = resolved.pricing;
      } else {
        // Nothing configured for this service — same flat split every path already falls back to
        // for an unpriced booking, applied to just these lines instead of dropping them to 0.
        const inclusive = linesCustomerValue(items);
        const base = inclusive / (1 + (Number(gst) || 0) / 100);
        payout = parseFloat((base * ((Number(split) || 0) / 100)).toFixed(2));
        source = 'split_fallback';
        console.warn(`[BookingPayout] Booking ${booking._id || ''}: service ${group.serviceId} has no package/Price Matrix payout in this zone — paid ${split}% split (₹${payout}) for its lines.`);
      }
    }

    total += payout;
    groups.push({ serviceId: group.serviceId, payout, source });
  }

  return { totalPayoutBase: parseFloat(total.toFixed(2)), pricing: mainPricing || firstPricing, groups };
};

module.exports = { loadBookingPricings, resolveMultiServicePayout };
