// Price maths of the interior catalog (Master Product -> Product -> Element), used by the admin
// Page Builder preview and Price Matrix. Same rules as Backend/utils/interiorPricing.js:
//   line total = element price (zone-adjusted) x line quantity
//   startsAt   = sum of the non-optional lines;  estimated = startsAt + add-ons
//   price 0    = "Included"

/** The element as a zone sees it ('' = default prices), or null when switched off there. */
export const applyZone = (element, zoneId) => {
  const row = zoneId ? (element.zonePrices || []).find((r) => String(r.zoneId) === String(zoneId)) : null;
  if (row && row.isActive === false) return null;
  return row ? { ...element, price: row.price, mrp: row.mrp } : element;
};

/** Product element lines joined with element docs: [{ ...element, line }]. */
export const joinLines = (lines, elementsById) =>
  (lines || [])
    .map((line) => {
      const el = elementsById.get(String(line.elementId));
      if (!el || el.isActive === false) return null;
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

export const buildPricing = (joined) => {
  const priceDetails = joined.map((el) => {
    const quantity = el.line?.quantity || 1;
    const unitPrice = Number(el.price) || 0;
    return {
      elementId: String(el._id),
      title: el.line?.lineTitle || el.name,
      subtitle: el.line?.shortNote || '',
      icon: el.line?.lineIcon || 'base',
      quantity,
      unitPrice,
      priceUnit: el.priceUnit || 'piece',
      total: unitPrice * quantity,
      isIncluded: unitPrice === 0,
      isOptional: !!el.line?.isOptional
    };
  });
  const startsAt = priceDetails.filter((l) => !l.isOptional).reduce((s, l) => s + l.total, 0);
  const addOns = priceDetails.filter((l) => l.isOptional).reduce((s, l) => s + l.total, 0);
  return { priceDetails, startsAt, estimatedTotal: startsAt + addOns };
};
