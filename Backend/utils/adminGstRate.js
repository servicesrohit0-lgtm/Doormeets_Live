const PricingConfig = require('../models/PricingConfig');
const Settings = require('../models/Settings');

/**
 * The GST % applied to the ADMIN's income on a booking — the Price Matrix row's gstPercentage for
 * the booked service (zone row first, then the global row), exactly what commissionService.js
 * uses for the admin margin on the service itself. Anything the platform earns on the same booking
 * (e.g. an admin-imposed penalty) must be taxed at this same rate, not a separate one.
 * Falls back to Settings.serviceGstPercentage, then 18.
 */
const resolveAdminGstPct = async ({ serviceId, zoneId } = {}) => {
  let fallback = 18;
  try {
    const g = await Settings.findOne({ type: 'global' }).select('serviceGstPercentage').lean();
    if (g && g.serviceGstPercentage !== undefined && g.serviceGstPercentage !== null) {
      fallback = Number(g.serviceGstPercentage);
      if (!Number.isFinite(fallback)) fallback = 18;
    }
  } catch (e) { /* keep 18 */ }

  if (!serviceId) return fallback;
  try {
    const rows = await PricingConfig.find({ serviceId, isActive: { $ne: false } })
      .select('zoneId variantId gstPercentage').lean();
    if (!rows.length) return fallback;
    const z = zoneId ? String(zoneId) : null;
    const inZone = (r) => z && r.zoneId && String(r.zoneId) === z;
    const row =
      rows.find((r) => !r.variantId && inZone(r)) ||
      rows.find((r) => inZone(r)) ||
      rows.find((r) => !r.variantId && !r.zoneId) ||
      rows[0];
    const pct = Number(row && row.gstPercentage);
    return Number.isFinite(pct) ? pct : fallback;
  } catch (e) {
    return fallback;
  }
};

module.exports = { resolveAdminGstPct };
