const PaintBrand = require('../models/PaintBrand');
const ExteriorPaint = require('../models/ExteriorPaint');
const PaintColor = require('../models/PaintColor');

/**
 * The paints an "Add exterior" block can use come from two places:
 *   - the Exterior paints tab (ExteriorPaint), and
 *   - a brand tier that has its own exterior rate (added under the tier's interior coverage).
 * A tier's exterior entry is handed out in the same shape as an ExteriorPaint, with the tier's id as
 * its id, so the vendor app and the calculator treat both the same way.
 * `colors`: an Exterior-tab paint has its own list; a brand tier offers the brand's colours.
 */
const fromTier = (brand, tier, colors) => ({
  _id: tier._id,
  colors: colors.filter((c) => String(c.brandId) === String(brand._id)),
  name: `${brand.name} ${tier.name}`,
  description: brand.description || '',
  ratePerSqft: Number(tier.exterior.ratePerSqft) || 0,
  labourRatePerSqft: Number(tier.exterior.labourRatePerSqft) || 0,
  packs: tier.exterior.packs || []
});

const hasExterior = (tier) => tier?.exterior?.ratePerSqft !== null && tier?.exterior?.ratePerSqft !== undefined;

const brandColors = (brands, query = {}) => (brands.length
  ? PaintColor.find({ brandId: { $in: brands.map((b) => b._id) }, isDeleted: false, ...query }).sort({ displayOrder: 1, name: 1 }).lean()
  : []);

/** What the vendor can pick for an exterior block: shown paints first from the Exterior tab, then the brands'. */
const exteriorPaintOptions = async () => {
  const [paints, brands] = await Promise.all([
    ExteriorPaint.find({ isDeleted: false, status: true }).sort({ displayOrder: 1, name: 1 }).lean(),
    PaintBrand.find({ isDeleted: false, status: true }).sort({ displayOrder: 1, name: 1 }).lean()
  ]);
  const colors = await brandColors(brands, { status: true });
  const ofBrands = brands.flatMap((b) => (b.tiers || []).filter((t) => t.status !== false && hasExterior(t)).map((t) => fromTier(b, t, colors)));
  // a hidden shade is not offered
  return [...paints.map((p) => ({ ...p, colors: (p.colors || []).filter((c) => c.status !== false) })), ...ofBrands];
};

/** The picked exterior paints by id (either kind). A hidden one still prices a quote that already uses it. */
const findExteriorPaints = async (ids) => {
  if (!ids.length) return [];
  const paints = await ExteriorPaint.find({ _id: { $in: ids }, isDeleted: false }).lean();
  const found = new Set(paints.map((p) => String(p._id)));
  const rest = ids.filter((id) => !found.has(String(id)));
  if (!rest.length) return paints;
  const brands = await PaintBrand.find({ isDeleted: false, 'tiers._id': { $in: rest } }).lean();
  const colors = await brandColors(brands);
  const ofBrands = brands.flatMap((b) => (b.tiers || []).filter((t) => rest.includes(String(t._id)) && hasExterior(t)).map((t) => fromTier(b, t, colors)));
  return [...paints, ...ofBrands];
};

module.exports = { exteriorPaintOptions, findExteriorPaints };
