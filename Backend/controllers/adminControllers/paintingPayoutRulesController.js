const PaintingRateCard = require('../../models/PaintingRateCard');
const { labourPercentOf } = require('../../utils/paintingPayoutSplit');
const { rulesOf } = require('../../utils/paintingSiteCheck');

/**
 * Admin > Settings > Painting Settings: the advance %, the vendor's % of the labour cost, the vendor's
 * own advance, when the vendor gets the material money, and the GPS check of painting work. Taxes and
 * commissions are set on the Commission and Financial Info pages.
 */

class BadInput extends Error {}

const percent = (value, label) => {
  const n = Number(value);
  if (value === '' || value === null || !Number.isFinite(n) || n < 0 || n > 100) throw new BadInput(`${label} must be between 0 and 100.`);
  return Math.round(n * 100) / 100;
};

const RELEASE = ['completion', 'advance'];
const view = (card) => ({
  advancePercent: Number(card.advancePercent) || 0,
  vendorLabourPercent: labourPercentOf(card),
  materialRelease: card.payoutRules?.materialRelease || 'completion',
  vendorAdvancePercent: Number(card.payoutRules?.vendorAdvancePercent) || 0,
  locationCheck: rulesOf(card).enabled,
  locationRadiusM: rulesOf(card).radiusM
});

const fail = (res, error, fallback) => {
  if (error instanceof BadInput) return res.status(400).json({ success: false, message: error.message });
  console.error(`[PaintingPayoutRules] ${fallback}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

/** GET /api/admin/painting/payout-rules */
exports.getPayoutRules = async (req, res) => {
  try {
    res.json({ success: true, data: view(await PaintingRateCard.getCard()) });
  } catch (error) {
    fail(res, error, 'Failed to load the painting settings');
  }
};

/** PUT /api/admin/painting/payout-rules  { advancePercent?, vendorLabourPercent?, materialRelease?, vendorAdvancePercent?, locationCheck?, locationRadiusM? } */
exports.savePayoutRules = async (req, res) => {
  try {
    // money rules for the whole platform: the Super Admin, or a role given "configure" on Settings (checked by the access guard)
    if (String(req.user?.role || '').toUpperCase() !== 'SUPER_ADMIN' && !req.user?.roleId) {
      return res.status(403).json({ success: false, message: 'Only the Super Admin (or a role with Settings access) can change these settings.' });
    }
    const { advancePercent, vendorLabourPercent, materialRelease, vendorAdvancePercent, locationCheck, locationRadiusM } = req.body || {};
    if (locationCheck !== undefined && typeof locationCheck !== 'boolean') throw new BadInput('Switch the location check on or off.');
    const radius = Number(locationRadiusM);
    if (locationRadiusM !== undefined && !(Number.isInteger(radius) && radius >= 50 && radius <= 5000)) throw new BadInput('The allowed distance must be a whole number from 50 to 5000 metres.');
    if (materialRelease !== undefined && !RELEASE.includes(materialRelease)) throw new BadInput('Choose when the vendor gets the material money.');
    const card = await PaintingRateCard.getCard();
    if (advancePercent !== undefined) card.advancePercent = percent(advancePercent, 'Advance');
    if (vendorLabourPercent !== undefined) card.set('payoutRules.vendorLabourPercent', percent(vendorLabourPercent, 'Vendor share of labour'));
    if (materialRelease !== undefined) card.set('payoutRules.materialRelease', materialRelease);
    if (vendorAdvancePercent !== undefined) card.set('payoutRules.vendorAdvancePercent', percent(vendorAdvancePercent, 'Vendor advance'));
    if (locationCheck !== undefined) card.set('siteCheck.enabled', locationCheck);
    if (locationRadiusM !== undefined) card.set('siteCheck.radiusM', radius);
    await card.save();
    res.json({ success: true, message: 'Painting settings saved', data: view(card) });
  } catch (error) {
    fail(res, error, 'Failed to save the painting settings');
  }
};
