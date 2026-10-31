const PaintingEstimate = require('../models/PaintingEstimate');

const same = (a, b) => String(a) === String(b);

// The estimate of one service as a customer in `zoneId` sees it. Options without a price in the zone (or
// switched off) are dropped. A service is `available` in the zone only when every required group still has at
// least one option left — otherwise it is hidden there. `startsAt` = default (else cheapest) option of each
// required group added up, the "Starts at" on the card.
const estimateForZone = (est, zoneId) => {
  if (!est || !zoneId) return null;
  const groups = (est.groups || [])
    .map((g) => ({
      _id: g._id,
      title: g.title,
      required: g.required !== false,
      multiple: !!g.multiple,
      options: (g.options || [])
        .filter((o) => o.isActive !== false)
        .map((o) => {
          const row = (o.prices || []).find((p) => same(p.zoneId, zoneId));
          return row ? {
            _id: o._id, title: o.title, tag: o.tag || '', description: o.description || '', imageUrl: o.imageUrl || '',
            price: Number(row.price) || 0, isDefault: !!o.isDefault, brandId: o.brandId || null, tierId: o.tierId || null
          } : null;
        })
        .filter(Boolean)
    }))
    .filter((g) => g.options.length > 0);

  const requiredMissing = (est.groups || []).some((g) => g.required !== false && !groups.some((x) => same(x._id, g._id)));
  const hasRequired = groups.some((g) => g.required);
  const available = !requiredMissing && hasRequired;
  const startsAt = groups.filter((g) => g.required).reduce((sum, g) => {
    const pick = g.options.find((o) => o.isDefault) || g.options.reduce((a, b) => (b.price < a.price ? b : a));
    return sum + pick.price;
  }, 0);

  return { available, startsAt, areaSqft: est.areaSqft || 0, durationHours: est.durationHours || 0, groups };
};

const loadEstimates = async (serviceIds) => {
  const rows = await PaintingEstimate.find({ serviceId: { $in: serviceIds } }).lean();
  return new Map(rows.map((r) => [String(r.serviceId), r]));
};

module.exports = { estimateForZone, loadEstimates };
