const PricingConfig = require('../models/PricingConfig');

// Consultation fee of an IMAGE_CONSULTANT (image_base) service in a zone. It comes from the
// service's normal Price Matrix row (PricingConfig, no variant) — the same row that carries the
// vendor payout / acceptance deduction / COD settings — so what the customer is shown, what
// createBooking charges and what settles are always one number. Shared by the public page endpoint
// and createBooking.
//   - the zone's own row wins, else the global (no-zone) row
//   - no rows at all            → free consultation (fee 0)
//   - rows exist but none fits  → not bookable in this zone ("not priced for your zone")
const resolveConsultationFee = async (serviceId, zoneId) => {
  if (!serviceId) return { available: true, fee: 0 };
  const rows = await PricingConfig.find({
    serviceId,
    isActive: { $ne: false },
    $or: [{ variantId: null }, { variantId: { $exists: false } }]
  }).select('zoneId customerPrice').lean();
  if (rows.length === 0) return { available: true, fee: 0 };
  const zoneRow = zoneId ? rows.find((r) => r.zoneId && String(r.zoneId) === String(zoneId)) : null;
  const row = zoneRow || rows.find((r) => !r.zoneId);
  if (!row) return { available: false, fee: 0 };
  return { available: true, fee: Number(row.customerPrice) || 0 };
};

module.exports = { resolveConsultationFee };
