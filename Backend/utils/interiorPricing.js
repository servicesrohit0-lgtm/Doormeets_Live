// Price maths of the interior catalog: Product price = sum of its element lines.
//
//   line total  = element unit price (zone-adjusted) x line quantity
//   startsAt    = sum of line totals of the non-optional lines          ("Starts at ₹24,999")
//   estimated   = startsAt + the optional add-ons                       ("Estimated total ₹34,299")
//
// An element priced 0 is "Included" (shown as a badge, adds nothing).
// Keep in sync with Frontend/src/utils/interiorPricing.js (admin preview + price matrix).

const zoneRow = (rows, zoneId) => (zoneId ? (rows || []).find((r) => String(r.zoneId) === String(zoneId)) : null);

/** The element as the given zone sees it, or null when the admin switched it off there. */
const applyZone = (element, zoneId) => {
  // An interior catalog element has ONE price — the one the admin sets on the element. The old
  // per-zone price rows (the removed Price Matrix) must never change what customers see, otherwise
  // the price on the admin side and the customer side disagree.
  if (element.isInteriorElement) {
    const { zonePrices, ...plain } = element;
    return plain;
  }
  const row = zoneRow(element.zonePrices, zoneId);
  if (row && row.isActive === false) return null;
  const { zonePrices, ...rest } = element;
  return row ? { ...rest, price: row.price, mrp: row.mrp } : rest;
};

/**
 * A product's element lines joined with the element documents (already zone-adjusted, keyed by
 * id). Lines whose element is missing, inactive or off in the zone are dropped.
 * Each result is the element plus how this product uses it: { ...element, line: {...} }.
 */
const joinLines = (lines, elementsById) =>
  (lines || [])
    .map((line) => {
      const el = elementsById.get(String(line.elementId));
      if (!el) return null;
      return {
        ...el,
        line: {
          quantity: Math.max(1, Number(line.quantity) || 1),
          isOptional: !!line.isOptional,
          lineTitle: line.lineTitle || '',
          shortNote: line.shortNote || '',
          lineIcon: line.lineIcon || 'base'
        }
      };
    })
    .filter(Boolean);

const toPriceLine = (el) => {
  const line = el.line || {};
  const quantity = Math.max(1, Number(line.quantity) || 1);
  const unitPrice = Number(el.price) || 0;
  return {
    elementId: String(el._id),
    title: line.lineTitle || el.name,
    subtitle: line.shortNote || '',
    icon: line.lineIcon || 'base',
    quantity,
    unitPrice,
    priceUnit: el.priceUnit || 'piece',
    total: unitPrice * quantity,
    isIncluded: unitPrice === 0,
    isOptional: !!line.isOptional
  };
};

/** Totals for joined lines (see joinLines). */
const buildPricing = (joined) => {
  const priceDetails = joined.map(toPriceLine);
  const startsAt = priceDetails.filter((l) => !l.isOptional).reduce((s, l) => s + l.total, 0);
  const addOns = priceDetails.filter((l) => l.isOptional).reduce((s, l) => s + l.total, 0);
  return { priceDetails, startsAt, estimatedTotal: startsAt + addOns };
};

module.exports = { applyZone, joinLines, buildPricing, toPriceLine };
