const { calculateInclusiveGST, calculateInclusiveTaxSplit } = require('./gstCalculator');

/**
 * Settle one service line — the originally booked service, a vendor-added catalog extra, or a
 * plain ad-hoc extra item typed in at cash-collection time — through the exact same cascade used
 * for the main booking's commission split in services/commissionService.js:
 *   vendor payout base → sgst + cgst + platform commission (parallel, off the base) →
 *   remaining → level commission (off the remaining) → vendor's net earning.
 * Admin's margin is this item's GST-inclusive customer total minus the vendor's GROSS base
 * payout (before the cascade above), then split by the item's own GST% the same way the main
 * booking's admin margin is (see splitMarginGst in commissionService.js).
 *
 * Shared by vendorBillController.js (the "Add Services" screen) and cashCollectionController.js
 * (extra items typed in while collecting cash) so both add-on paths pay the vendor identically —
 * see cashCollectionController.js#confirmCashCollection for why that second path needed this too.
 */
const settleServiceLine = ({ itemTotal, vendorPayoutBase, gstPct, gstIncluded, sgstPct, cgstPct, platformCommPct, levelCommPct }) => {
  // Round each deduction to paise before subtracting it — same rule as
  // services/commissionService.js#applyVendorDeductions, so a bill and the commission engine
  // can never differ by a rounding paisa on the same base. See the note there for why.
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

  const base = Math.max(0, Number(vendorPayoutBase) || 0);
  const vendorTax = calculateInclusiveTaxSplit(base, { cgstPct, sgstPct });
  const sgstAmount = vendorTax.sgst;
  const cgstAmount = vendorTax.cgst;
  const afterTax = vendorTax.taxableAmount;

  // Platform commission and level commission are each extracted via the SAME Pre-Tax-inclusive
  // formula the SGST/CGST above uses (total × 100 ÷ (100 + rate)), chained off the previous
  // step's leftover — not a flat % of whatever remained. E.g. ₹2333.33 left after 5% tax, then
  // 5% level commission via this formula, gives ₹2222.21 net (not ₹2216.66, a flat 5% of
  // 2333.33). Matches services/commissionService.js#applyVendorDeductions.
  const platformCommissionAmount = r2(afterTax * ((Number(platformCommPct) || 0) / 100));
  const afterPlatformCommission = r2(afterTax - platformCommissionAmount);

  // Level commission is a plain percentage of what's left (₹497.14 × 10% = ₹49.71), not the
  // inclusive extraction — same rule as services/commissionService.js#applyVendorDeductions.
  const levelCommissionAmount = r2(afterPlatformCommission * ((Number(levelCommPct) || 0) / 100));
  const vendorEarning = Math.max(0, r2(afterPlatformCommission - levelCommissionAmount));

  const adminMarginGross = r2(Math.max(0, (Number(itemTotal) || 0) - base));
  const marginTax = calculateInclusiveGST(adminMarginGross, gstPct);
  const marginGst = gstIncluded !== false ? marginTax.totalGST : r2(adminMarginGross * (Number(gstPct) || 0) / 100);
  const adminMarginNet = gstIncluded !== false ? marginTax.baseAmount : adminMarginGross;

  return {
    vendorEarning,
    sgstAmount,
    cgstAmount,
    platformCommissionAmount,
    levelCommissionAmount,
    adminMarginGross,
    adminMarginGst: marginGst,
    adminMarginNet
  };
};

/**
 * Platform commission + level commission taken out of the vendor's payout are admin revenue, so
 * they join admin's margin gross and net. NO GST is charged on them — GST stays only on the
 * service/instant margin. Takes and returns { gross, gst, net }; gstPct/gstIncluded are accepted
 * for call-site symmetry but intentionally unused.
 */
const foldCommissionIntoMargin = ({ gross, gst, net }, commission) => {
  const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
  const c = Math.max(0, Number(commission) || 0);
  return { gross: r2(gross + c), gst: r2(gst), net: r2(net + c) };
};

/** Pick l1/l2/l3 commission % from a config-like object based on the vendor's assigned tier. */
const pickLevelCommission = (configObj, currentLevel, fallback) => {
  const level = String(currentLevel || 'L3').toUpperCase();
  if (!configObj) return fallback;
  if (level === 'L1') return configObj.l1Commission ?? fallback;
  if (level === 'L2') return configObj.l2Commission ?? fallback;
  return configObj.l3Commission ?? fallback;
};

module.exports = { settleServiceLine, pickLevelCommission, foldCommissionIntoMargin };
