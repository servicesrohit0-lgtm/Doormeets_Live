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
 * @returns {number} units to multiply the row's per-unit figures by (never 0)
 */
const bookedQuantityForRow = (booking, pricingRow) => {
  const items = Array.isArray(booking?.bookedItems) ? booking.bookedItems : [];
  if (items.length === 0) return 1;

  const rowVariantId = pricingRow && pricingRow.variantId ? String(pricingRow.variantId) : null;

  let total = 0;
  if (!rowVariantId) {
    total = items.reduce((sum, item) => sum + (Number(item?.quantity) || 1), 0);
  } else {
    for (const item of items) {
      const lineQty = Number(item?.quantity) || 1;
      for (const { variantId, quantity } of lineVariants(item)) {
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
const resolveTotalVendorPayoutBase = (pricings, booking) => {
  if (!Array.isArray(pricings) || pricings.length === 0) return { totalPayoutBase: 0, pricing: null };

  const variantIds = bookedVariantIds(booking);

  if (variantIds.length > 0) {
    let total = 0;
    let matched = 0;
    let firstRow = null;

    for (const item of booking?.bookedItems || []) {
      const lineQty = Number(item?.quantity) || 1;
      for (const { variantId, quantity } of lineVariants(item)) {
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

module.exports = { resolvePricingRow, bookedVariantIds, bookedLineVariants, bookedQuantityForRow, resolveTotalVendorPayoutBase };
