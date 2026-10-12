/**
 * Pick the PricingConfig row that applies to a booking.
 *
 * There is exactly one correct precedence, and it must be identical everywhere money is
 * derived — the acceptance fee quoted in the vendor pop-up, the fee actually charged on
 * accept, the payout at completion, and the admin earnings report. When these disagree a
 * vendor is shown one deduction and charged another.
 *
 * Precedence, most specific first:
 *   1. a booked variant's row for THIS zone
 *   2. a booked variant's global row (zoneId null)
 *   3. a base-service row for THIS zone
 *   4. a base-service row for this brand
 *   5. a global base-service row
 *   6. any base-service row
 *
 * A variant row is never substituted for a base-service row or vice versa — they price
 * different things. One zone's row is never used for another zone; that would leak regional
 * pricing across zones.
 *
 * Historical note: these lookups used to branch on `booking.cityId` / `p.cityId`. Neither
 * field exists on Booking or PricingConfig, so that branch could never match, and the fallback
 * `p => !p.cityId && !p.brandId` collapsed to "first row without a brand" — frequently another
 * zone's row, or a variant row. Zone-specific pricing was effectively ignored.
 */

/**
 * Every variant booked on one line, normalised to { variantId, quantity } across all the shapes
 * a line may carry:
 *   selectedVariants[{ variantId, quantity }] - current
 *   variantIds[]                              - earlier build, quantity 1 each
 *   variantId                                 - single legacy value
 */
const lineVariants = (item) => {
  if (Array.isArray(item?.selectedVariants) && item.selectedVariants.length) {
    return item.selectedVariants
      .filter(v => v && v.variantId)
      .map(v => ({ variantId: v.variantId, quantity: Number(v.quantity) || 1 }));
  }
  if (Array.isArray(item?.variantIds) && item.variantIds.length) {
    return item.variantIds.filter(Boolean).map(variantId => ({ variantId, quantity: 1 }));
  }
  return item?.variantId ? [{ variantId: item.variantId, quantity: 1 }] : [];
};

/**
 * The variants of one line with the quantity the line's PRICE actually covers.
 *
 * The customer pays card.price × line quantity (userBookingController's totalServiceValue). Some
 * cart flows also write the line's count into every variant's own quantity (a "Regular switch"
 * line ×4 arrives as quantity 4 AND variant quantity 4, at card.price = one switch). Multiplying
 * a payout by both then pays the vendor for 16 switches while the customer paid for 4.
 *
 * So a variant quantity above 1 only counts when the card price includes it: we compare the card
 * price with the line's variants priced at their own quantities vs. at one each (each variant's
 * Price Matrix customerPrice for this zone) and keep whichever the card price matches. When the
 * prices can't be compared (no rows / no card price) the line is returned unchanged.
 *
 * @param {Object} item     - one bookedItems line
 * @param {Array}  pricings - PricingConfig rows that include this line's variant rows
 * @param {Object} booking  - for the zone
 */
const effectiveLineVariants = (item, pricings, booking) => {
  const variants = lineVariants(item);
  if (!variants.some((v) => v.quantity > 1)) return variants;
  const card = Number(item?.card?.price ?? item?.price) || 0;
  if (!card || !Array.isArray(pricings) || pricings.length === 0) return variants;

  const zoneId = booking?.zoneId ? String(booking.zoneId) : null;
  const priceOf = (variantId) => {
    const rows = pricings.filter((p) => p.variantId && String(p.variantId) === String(variantId));
    const row = rows.find((p) => zoneId && p.zoneId && String(p.zoneId) === zoneId) || rows.find((p) => !p.zoneId);
    return row ? Number(row.customerPrice) : null;
  };
  const prices = variants.map((v) => priceOf(v.variantId));
  if (prices.some((p) => p === null || !Number.isFinite(p))) return variants;

  const withQty = variants.reduce((sum, v, i) => sum + prices[i] * v.quantity, 0);
  const oneEach = prices.reduce((sum, p) => sum + p, 0);
  return Math.abs(oneEach - card) < Math.abs(withQty - card)
    ? variants.map((v) => ({ ...v, quantity: 1 }))
    : variants;
};

/**
 * Every booked variant paired with the service its line belongs to — [{ serviceId, variantId }].
 * Needed where a rule is about ONE service's variants (a variant-limited promo) and the cart may
 * hold several services, so a flat list of variant ids can't say which service each belongs to.
 */
const bookedLineVariants = (booking) =>
  (booking?.bookedItems || []).flatMap((item) => {
    const raw = item?.serviceId;
    const serviceId = raw && typeof raw === 'object' ? String(raw._id || raw.id || '') : String(raw || '');
    return lineVariants(item).map((v) => ({ serviceId, variantId: String(v.variantId) }));
  });

/** Every variant id booked on this booking, across all line shapes. */
const bookedVariantIds = (booking) =>
  (booking?.bookedItems || []).flatMap(lineVariants).map(v => String(v.variantId));

/**
 * How many units the PER-UNIT money fields on a resolved PricingConfig row (vendorPayoutBase,
 * vendorAcceptanceFee) apply to for this booking.
 *
 * A PricingConfig row prices exactly ONE unit, but the customer side of a booking is already
 * quantity-scaled — booking.basePrice is Σ(line price × line quantity), see
 * userBookingController's totalServiceValue. Anything derived from a row's per-unit
 * vendorPayoutBase therefore has to be scaled the same way. Without it, a customer who books the
 * same service twice pays for two while the vendor is paid for one, and the missing unit silently
 * lands in admin's margin (and, on a cash job, in the dues the vendor still has to remit). Every
 * other payout input already multiplies by quantity — packages in acceptanceFeeHelper.js,
 * variants and catalog add-ons in commissionService.js — so the base-service row was the single
 * remaining per-unit leak.
 *
 * Base-service row: every booked line is priced by that one row → sum of the line quantities.
 * Variant row: only the lines that actually booked THAT variant count, each at its per-variant
 * quantity × its line quantity (a "2x" line carrying a "3x" variant is 6 units).
 *
 * @param {Object} booking    - needs bookedItems
 * @param {Object} pricingRow - the row resolved by resolvePricingRow (may be null)
 * @param {Array}  [pricings] - rows incl. the variant's own, to tell whether a variant quantity is
 *   part of the card price (see effectiveLineVariants); omitted = variant quantities taken as-is
 * @returns {number} units to multiply the row's per-unit figures by (never 0)
 */
const bookedQuantityForRow = (booking, pricingRow, pricings = null) => {
  const items = Array.isArray(booking?.bookedItems) ? booking.bookedItems : [];
  if (items.length === 0) return 1;

  const rowVariantId = pricingRow && pricingRow.variantId ? String(pricingRow.variantId) : null;

  let total = 0;
  if (!rowVariantId) {
    total = items.reduce((sum, item) => sum + (Number(item?.quantity) || 1), 0);
  } else {
    for (const item of items) {
      const lineQty = Number(item?.quantity) || 1;
      const variantsOfLine = pricings ? effectiveLineVariants(item, pricings, booking) : lineVariants(item);
      for (const { variantId, quantity } of variantsOfLine) {
        if (String(variantId) === rowVariantId) total += quantity * lineQty;
      }
    }
  }

  // A booking carrying no usable quantity information must behave exactly as it did before.
  return total > 0 ? total : 1;
};

/**
 * @param {Array} pricings - PricingConfig rows already loaded for this service
 * @param {Object} booking  - needs zoneId, brandId and (optionally) bookedItems
 * @returns {Object|null}
 */
const resolvePricingRow = (pricings, booking) => {
  if (!Array.isArray(pricings) || pricings.length === 0) return null;

  const zoneId = booking?.zoneId ? String(booking.zoneId) : null;
  const brandId = booking?.brandId ? String(booking.brandId) : null;

  const matchesZone = p => zoneId && p.zoneId && String(p.zoneId) === zoneId;
  const isGlobalZone = p => !p.zoneId;
  const isBaseRow = p => !p.variantId;
  const pick = (predicate) => pricings.find(predicate) || null;

  const variantIds = bookedVariantIds(booking);
  if (variantIds.length > 0) {
    const isBookedVariant = p => p.variantId && variantIds.includes(String(p.variantId));
    const variantRow =
      pick(p => isBookedVariant(p) && matchesZone(p)) ||
      pick(p => isBookedVariant(p) && isGlobalZone(p));
    if (variantRow) return variantRow;
  }

  return (
    pick(p => isBaseRow(p) && matchesZone(p)) ||
    pick(p => isBaseRow(p) && brandId && p.brandId && String(p.brandId) === brandId) ||
    pick(p => isBaseRow(p) && isGlobalZone(p) && !p.brandId) ||
    pick(isBaseRow) ||
    null
  );
};

/**
 * Total vendor payout BASE across every DISTINCT service/variant a booking actually books, at
 * per-unit rates resolved from PricingConfig.
 *
 * resolvePricingRow was built around a booking that books ONE service (at any quantity); every
 * payout path multiplied that single row's vendorPayoutBase by the booking's total quantity via
 * bookedQuantityForRow. That silently dropped every OTHER service's payout the moment a booking
 * bundled several DIFFERENT services/variants together in one booking.bookedItems array (e.g.
 * "Regular switch" + "Power switch (16 AMP)" booked as two separate lines) — resolvePricingRow
 * only ever returns ONE row, so only the first-matched service got paid; the rest silently
 * became extra admin margin instead of vendor payout.
 *
 * For a single-service booking (at any quantity) this returns exactly what
 * `resolvePricingRow(pricings, booking).vendorPayoutBase * bookedQuantityForRow(...)` already
 * gave — fully backward compatible. For a booking with multiple distinct booked variants, it
 * resolves and pays each one separately (each against its OWN zone-matched row, and each line's
 * own quantity), then sums.
 *
 * services/commissionService.js#processBookingCompletion has carried the same per-variant
 * summing logic inline for its own path since before this was extracted; this is that same
 * logic, factored out so vendor payout can never again drift back to the single-row shortcut
 * (see vendorBillController.js#createOrUpdateBill's original-service payout, which used to).
 *
 * @param {Array} pricings - PricingConfig rows for this booking's serviceId.
 * @param {Object} booking - needs bookedItems, zoneId, brandId.
 * @returns {{ totalPayoutBase: number, pricing: Object|null }} pricing is the first-matched row
 *   (kept for callers that also need its GST%/commission rates), null if nothing matched.
 */
const resolveSingleServicePayoutBase = (pricings, booking) => {
  if (!Array.isArray(pricings) || pricings.length === 0) return { totalPayoutBase: 0, pricing: null };

  const variantIds = bookedVariantIds(booking);

  if (variantIds.length > 0) {
    let total = 0;
    let matched = 0;
    let firstRow = null;

    for (const item of booking?.bookedItems || []) {
      const lineQty = Number(item?.quantity) || 1;
      for (const { variantId, quantity } of effectiveLineVariants(item, pricings, booking)) {
        const variantPricings = pricings.filter(p => p.variantId && String(p.variantId) === String(variantId));
        if (variantPricings.length === 0) continue;
        const row = resolvePricingRow(variantPricings, booking);
        if (!row) continue;
        matched += 1;
        if (!firstRow) firstRow = row;
        total += (Number(row.vendorPayoutBase) || 0) * quantity * lineQty;
      }
    }

    if (matched > 0) {
      return { totalPayoutBase: parseFloat(total.toFixed(2)), pricing: firstRow };
    }
  }

  // No variants at all (or none resolved against a PricingConfig row) — a plain base-service
  // booking, unchanged single-row behavior.
  const row = resolvePricingRow(pricings, booking);
  if (!row) return { totalPayoutBase: 0, pricing: null };
  const perUnitPayoutBase = row.vendorPayoutBase !== undefined && row.vendorPayoutBase !== null ? row.vendorPayoutBase : 0;
  const qty = bookedQuantityForRow(booking, row);
  // MINUTE_BASED: a booking for more than the row's minimum minutes is priced (customer side) at
  // the minimum price + "Extra ₹/10 min" per extra 10 minutes, so the vendor is owed the matching
  // "vendor payout extra ₹/10 min" on top of the base payout. Only for rows that define an extra
  // rate; every other service is untouched.
  let extraForBookedDuration = 0;
  if (Number(row.pricePerMinute) > 0 && Number(row.vendorPayoutExtra) > 0) {
    const bookedMinutes = require('../services/minuteTimerService').parseBookedMinutes(booking);
    const minimum = Number(row.minimumMinutes) || 0;
    if (bookedMinutes && bookedMinutes > minimum) {
      extraForBookedDuration = Math.ceil((bookedMinutes - minimum) / 10) * Number(row.vendorPayoutExtra);
    }
  }
  return { totalPayoutBase: parseFloat((perUnitPayoutBase * qty + extraForBookedDuration).toFixed(2)), pricing: row };
};

const serviceIdOf = (v) => (v && typeof v === 'object' ? String(v._id || v.id || '') : (v ? String(v) : ''));

/**
 * Every service a booking books: its own serviceId plus each bookedItems line's serviceId.
 * The cart can put lines of DIFFERENT services (same category) into one booking, while the booking
 * itself stores only one serviceId — the first line's.
 */
const bookingServiceIds = (booking) => {
  const ids = [serviceIdOf(booking?.serviceId), ...(booking?.bookedItems || []).map((it) => serviceIdOf(it?.serviceId))];
  return Array.from(new Set(ids.filter(Boolean)));
};

/** True when the booking's lines span more than one service. */
const isMultiServiceBooking = (booking) => bookingServiceIds(booking).length > 1;

/**
 * The booking's lines grouped by the service each belongs to (a line without its own serviceId
 * belongs to the booking's serviceId). Each group is a sub-booking { zoneId, brandId, bookedItems }
 * that the single-service resolution below can price on its own.
 */
const groupBookingByService = (booking) => {
  const mainId = serviceIdOf(booking?.serviceId) || serviceIdOf(booking?.bookedItems?.[0]?.serviceId);
  const groups = new Map();
  for (const item of booking?.bookedItems || []) {
    const sid = serviceIdOf(item?.serviceId) || mainId;
    if (!groups.has(sid)) groups.set(sid, []);
    groups.get(sid).push(item);
  }
  return Array.from(groups.entries()).map(([serviceId, items]) => ({
    serviceId,
    isMain: serviceId === mainId,
    booking: { zoneId: booking?.zoneId, brandId: booking?.brandId, bookedItems: items }
  }));
};

/**
 * Total vendor payout BASE for a booking — see resolveSingleServicePayoutBase above.
 *
 * A booking whose lines span several DIFFERENT services (e.g. "Fabric Headboard Cleaning" +
 * "Other furniture" + "Fabric sofa cleaning" from one cart) is priced per service: each service's
 * lines against that service's own PricingConfig rows, then summed. Every payout path used to load
 * only the rows of booking.serviceId (the first line's service), so the other services' lines
 * matched no row and their payout silently became admin margin (booking DM-NK7UP: vendor paid for
 * 1 of 4 lines). Callers must therefore pass the rows of EVERY service in bookingServiceIds(booking)
 * — loadBookingPricings in utils/bookingPayout.js does that.
 *
 * Single-service bookings take the exact same path as before.
 *
 * @returns {{ totalPayoutBase: number, pricing: Object|null, unpricedServiceIds?: string[] }}
 *   pricing: the booking's own service's row when it has one (its GST/commission rates are used
 *   for the whole line), else the first row matched. unpricedServiceIds: services in a
 *   multi-service booking none of whose lines matched a row (they contributed 0 here).
 */
const resolveTotalVendorPayoutBase = (pricings, booking) => {
  if (!isMultiServiceBooking(booking)) return resolveSingleServicePayoutBase(pricings, booking);

  const rows = Array.isArray(pricings) ? pricings : [];
  let total = 0;
  let mainPricing = null;
  let firstPricing = null;
  const unpricedServiceIds = [];
  for (const group of groupBookingByService(booking)) {
    const groupRows = rows.filter((p) => serviceIdOf(p.serviceId) === group.serviceId);
    const resolved = resolveSingleServicePayoutBase(groupRows, group.booking);
    if (!resolved.pricing) {
      unpricedServiceIds.push(group.serviceId);
      continue;
    }
    total += resolved.totalPayoutBase;
    if (group.isMain && !mainPricing) mainPricing = resolved.pricing;
    if (!firstPricing) firstPricing = resolved.pricing;
  }
  return { totalPayoutBase: parseFloat(total.toFixed(2)), pricing: mainPricing || firstPricing, unpricedServiceIds };
};

module.exports = {
  resolvePricingRow,
  effectiveLineVariants,
  bookedVariantIds,
  bookedLineVariants,
  bookedQuantityForRow,
  resolveTotalVendorPayoutBase,
  resolveSingleServicePayoutBase,
  bookingServiceIds,
  isMultiServiceBooking,
  groupBookingByService,
  serviceIdOf
};
