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

/** Every variant id booked on this booking, across all line shapes. */
const bookedVariantIds = (booking) => {
  const fromItem = (item) => {
    if (Array.isArray(item.selectedVariants) && item.selectedVariants.length) {
      return item.selectedVariants.filter(v => v && v.variantId).map(v => v.variantId);
    }
    if (Array.isArray(item.variantIds) && item.variantIds.length) {
      return item.variantIds.filter(Boolean);
    }
    return item.variantId ? [item.variantId] : [];
  };

  return (booking?.bookedItems || []).flatMap(fromItem).map(String);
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

module.exports = { resolvePricingRow, bookedVariantIds };
