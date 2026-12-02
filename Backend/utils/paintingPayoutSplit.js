const { applyVendorDeductions, splitMarginGst, getVendorTaxPercents } = require('../services/commissionService');

/**
 * Who gets what on a painting job (used by paintingJobService.settlementOf).
 *
 * Only the vendor's % of the labour is a painting setting (Admin > Settings > Painting Settings).
 * Every tax and commission is the platform's own, the same ones bookings use:
 *   SGST + CGST          Admin > Financial Info > Vendor Tax by Registration Type
 *   GST on admin share   Admin > Financial Info > Platform GST
 *   platform commission  Admin > Commission > Platform Commission
 *   level commission     Admin > Commission > Job Commission (Level 1 / 2 / 3)
 *   TDS                  Admin > Commission > TDS Deduction for vendor earning
 *
 *   job total (GST-inclusive)
 *     vendor share   = labour on the quotation x the vendor's labour % (Painting Settings)
 *        - SGST + CGST          (taken out the inclusive way: x * 100 / (100 + rate))
 *        - platform commission  (% of what is left after that tax)
 *        - level commission     (% of what is left after the platform commission, by vendor level)
 *        - TDS                  (% of what is left after the commissions)
 *        = vendor net earning
 *     material       = paint, colour, putty, primer and the other finishes. Nobody's profit and no
 *                      tax: it goes to the vendor along with their earning, to pay the shop.
 *     platform share = the rest of the total: the other part of the labour, door & window paint,
 *                      seepage, crack seal, add-ons and delivery, LESS any discount
 *        - GST on it            (inclusive way)
 *        + the commissions taken from the vendor (no GST on them, same as on bookings)
 *        = platform net profit
 *
 * earning + material + platform net profit + GST + SGST + CGST + TDS = job total.
 */

const LEVELS = ['L1', 'L2', 'L3'];
// what the Commission page shows when nothing has been saved yet
const DEFAULT_LEVEL_COMMISSION = { L1: 10, L2: 15, L3: 20 };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const rate = (value, fallback) => Math.max(0, Number(value ?? fallback) || 0);

/** The painting setting: the % of the labour the vendor gets. */
const labourPercentOf = (card) => Number(card?.payoutRules?.vendorLabourPercent ?? 100);

/** The percentages that apply to one vendor, from the platform's settings. */
const ratesFor = ({ labourPercent, settings, vendorType, level }) => {
  const tax = getVendorTaxPercents(vendorType, settings);
  const vendorLevel = LEVELS.includes(level) ? level : 'L3';
  return {
    level: vendorLevel,
    labourPercent,
    gstPercent: rate(settings?.serviceGstPercentage, 18),
    sgstPercent: tax.sgstPct,
    cgstPercent: tax.cgstPct,
    taxPercent: tax.totalPct,
    platformCommissionPercent: rate(settings?.commissionPercentage, 20),
    levelCommissionPercent: rate(settings?.commissionRates?.[`level${vendorLevel.slice(1)}`], DEFAULT_LEVEL_COMMISSION[vendorLevel]),
    tdsPercent: rate(settings?.tdsPercentage, 1)
  };
};

// the parts of a quoted room that are material (utils/paintingSimpleCalculator.js: room.cost)
const MATERIAL_KEYS = ['paint', 'putty', 'primer', 'finishes', 'colour'];

/** The material money on a quotation, or null when it has no room costs to read it from. */
const materialAmountOf = (quotation) => {
  const costs = Array.from(quotation?.rooms || []).map((room) => room?.cost).filter(Boolean);
  if (!costs.length) return null;
  return r2(costs.reduce((total, cost) => total + MATERIAL_KEYS.reduce((t, k) => t + (Number(cost[k]) || 0), 0), 0));
};

const splitPaintingPayout = ({ total, labour, material = 0, rates }) => {
  const jobTotal = r2(Math.max(0, Number(total) || 0));
  const labourOnQuote = r2(Math.max(0, Number(labour) || 0));
  const labourInBill = Math.min(jobTotal, labourOnQuote); // never more than the bill itself

  const vendorShare = r2((labourInBill * rates.labourPercent) / 100);
  const d = applyVendorDeductions(vendorShare, {
    sgstPct: rates.sgstPercent,
    cgstPct: rates.cgstPercent,
    platformCommPct: rates.platformCommissionPercent,
    levelCommPct: rates.levelCommissionPercent
  });
  const tds = r2((d.net * rates.tdsPercent) / 100);

  // material is passed on in full; a discount comes out of the platform's share (which is why that can
  // go below zero on a very large one)
  const materialAmount = r2(Math.min(Math.max(0, Number(material) || 0), jobTotal));
  const platformShare = r2(jobTotal - vendorShare - materialAmount);
  const { gst } = splitMarginGst(Math.max(0, platformShare), rates.gstPercent, true);
  const shareAfterGst = r2(platformShare - gst);
  const netPayout = r2(d.net - tds);
  const commission = r2(d.platformCommission + d.levelCommission);
  const percentOfBill = (amount) => (jobTotal > 0 ? r2((amount * 100) / jobTotal) : 0);
  const vendorPercent = percentOfBill(vendorShare);
  const labourShare = r2(labourInBill - vendorShare);

  return {
    total: jobTotal,
    material: materialAmount,
    vendorReceives: r2(netPayout + materialAmount),
    platform: {
      percent: percentOfBill(platformShare),
      share: platformShare,
      labourPercent: r2(100 - rates.labourPercent),
      labourShare,
      otherShare: r2(platformShare - labourShare),
      gstPercent: rates.gstPercent,
      gst,
      shareAfterGst,
      commission,
      netProfit: r2(shareAfterGst + commission)
    },
    vendor: {
      percent: vendorPercent, // of the whole bill, for display
      labour: labourOnQuote,
      labourPercent: rates.labourPercent,
      share: vendorShare,
      sgstPercent: rates.sgstPercent,
      cgstPercent: rates.cgstPercent,
      taxPercent: rates.taxPercent,
      sgst: d.sgst,
      cgst: d.cgst,
      taxableShare: d.taxableBase,
      platformCommissionPercent: rates.platformCommissionPercent,
      platformCommission: d.platformCommission,
      level: rates.level,
      levelCommissionPercent: rates.levelCommissionPercent,
      levelCommission: d.levelCommission,
      netBeforeTds: d.net,
      tdsPercent: rates.tdsPercent,
      tds,
      netPayout
    }
  };
};

/** Everything that goes to the government out of one job. */
const taxesOf = ({ platform, vendor }) => ({
  platformGst: r2(platform.gst),
  vendorSgst: r2(vendor.sgst),
  vendorCgst: r2(vendor.cgst),
  tds: r2(vendor.tds),
  total: r2(platform.gst + vendor.sgst + vendor.cgst + vendor.tds)
});

module.exports = { labourPercentOf, materialAmountOf, ratesFor, splitPaintingPayout, taxesOf };
