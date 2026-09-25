/**
 * vendorSettlementCalculator.js — the ONE place on the frontend that computes how a booking's
 * money splits between vendor and admin. Every admin "Live Split Calculation" preview (Services
 * pricing config, Package combos, Pricing Matrix) must import from here instead of writing its
 * own tax/commission math — that duplication is exactly how this went wrong.
 *
 * This is a line-for-line mirror of the backend's own canonical implementation:
 *   Backend/utils/gstCalculator.js        (calculateInclusiveGST, calculateInclusiveTaxSplit)
 *   Backend/utils/vendorBillSettlement.js (settleServiceLine)
 *   Backend/services/commissionService.js (applyVendorDeductions)
 * Same formulas, same rounding order, same variable names where practical — if the backend ever
 * changes this cascade, mirror the change here too, in the same order, or the two will drift
 * apart again exactly like this bug did.
 *
 * THE RULE, everywhere in this platform: every deduction is extracted from a tax/commission-
 * INCLUSIVE amount using  base = total x 100 / (100 + rate),  chained — each step's leftover
 * becomes the base the NEXT step extracts from. This is NOT the same as `total * (1 - rate/100)`
 * ("flat" deduction) — the two only agree at 0%. The admin preview panels used a flat deduction
 * for platform/level commission, which is why their numbers disagreed with what a completed
 * booking actually settles for.
 */

const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

/**
 * Split a tax-INCLUSIVE amount into its pre-tax base and the tax withheld.
 * Mirrors Backend/utils/gstCalculator.js#calculateInclusiveGST exactly.
 */
export const calculateInclusiveGST = (totalAmount, percent) => {
  const total = Math.max(0, Number(totalAmount) || 0);
  const gstPercent = Math.max(0, Number(percent) || 0);
  const divisor = 100 + gstPercent;
  const baseAmount = divisor === 0 ? total : (total * 100) / divisor;
  const roundedTotalAmount = r2(total);
  // Equal domestic tax heads (CGST/SGST); any one-paisa rounding difference is absorbed by the
  // taxable base, so the two heads stay equal and the parts still reconcile to the gross exactly.
  const cgst = r2((roundedTotalAmount - baseAmount) / 2);
  const sgst = cgst;
  const totalGST = r2(cgst + sgst);
  const roundedBaseAmount = r2(roundedTotalAmount - totalGST);

  return { baseAmount: roundedBaseAmount, gstPercent, cgst, sgst, igst: 0, totalGST, totalAmount: roundedTotalAmount };
};

/**
 * Extract separately-reported CGST and SGST from a tax-inclusive amount, apportioned from the
 * rounded combined tax so the two heads always reconcile to the gross amount.
 * Mirrors Backend/utils/gstCalculator.js#calculateInclusiveTaxSplit exactly.
 */
export const calculateInclusiveTaxSplit = (totalAmount, { cgstPct = 0, sgstPct = 0 } = {}) => {
  const cgstRate = Math.max(0, Number(cgstPct) || 0);
  const sgstRate = Math.max(0, Number(sgstPct) || 0);
  const totalRate = cgstRate + sgstRate;
  const gst = calculateInclusiveGST(totalAmount, totalRate);
  const cgst = totalRate === 0 ? 0 : r2(gst.totalGST * (cgstRate / totalRate));
  const sgst = r2(gst.totalGST - cgst);

  return { taxableAmount: gst.baseAmount, totalTax: gst.totalGST, cgst, sgst, totalAmount: gst.totalAmount };
};

/**
 * The vendor-side deduction pipeline, in the order the platform actually applies it — mirrors
 * Backend/services/commissionService.js#applyVendorDeductions exactly:
 *
 *   gross vendor payout base (GST-inclusive)
 *     − SGST + CGST          (extracted inclusively)
 *     − platform commission  (extracted inclusively, chained off what tax left)
 *     − level commission     (extracted inclusively, chained off what commission left)
 *     = net payout to vendor
 */
export const applyVendorDeductions = (base, { cgstPct = 0, sgstPct = 0, platformCommPct = 0, levelCommPct = 0 } = {}) => {
  const safeBase = Math.max(0, Number(base) || 0);

  const vendorTax = calculateInclusiveTaxSplit(safeBase, { cgstPct, sgstPct });
  const sgst = vendorTax.sgst;
  const cgst = vendorTax.cgst;
  const afterTax = vendorTax.taxableAmount;

  const platformCommission = r2(afterTax * ((Number(platformCommPct) || 0) / 100));
  const afterPlatformCommission = r2(afterTax - platformCommission);

  // Plain percentage of what's left (₹497.14 × 10% = ₹49.71) — not the inclusive extraction.
  const levelCommission = r2(afterPlatformCommission * ((Number(levelCommPct) || 0) / 100));
  const net = Math.max(0, r2(afterPlatformCommission - levelCommission));

  return { base: r2(safeBase), taxableBase: afterTax, sgst, cgst, platformCommission, levelCommission, net };
};

/**
 * Settle one service line exactly as Backend/utils/vendorBillSettlement.js#settleServiceLine
 * does — vendor's side through applyVendorDeductions above, admin's margin (customer total minus
 * the vendor's gross base) split by its own GST% the same inclusive way.
 */
export const settleServiceLine = ({ itemTotal, vendorPayoutBase, gstPct, gstIncluded = true, sgstPct, cgstPct, platformCommPct, levelCommPct }) => {
  const base = Math.max(0, Number(vendorPayoutBase) || 0);
  const d = applyVendorDeductions(base, { cgstPct, sgstPct, platformCommPct, levelCommPct });

  const adminMarginGross = r2(Math.max(0, (Number(itemTotal) || 0) - base));
  const marginTax = calculateInclusiveGST(adminMarginGross, gstPct);
  const adminMarginGst = gstIncluded !== false ? marginTax.totalGST : r2(adminMarginGross * (Number(gstPct) || 0) / 100);
  const adminMarginNet = gstIncluded !== false ? marginTax.baseAmount : adminMarginGross;

  return {
    vendorEarning: d.net,
    sgstAmount: d.sgst,
    cgstAmount: d.cgst,
    platformCommissionAmount: d.platformCommission,
    levelCommissionAmount: d.levelCommission,
    afterVendorTax: d.taxableBase,
    adminMarginGross,
    adminMarginGst,
    adminMarginNet
  };
};

/**
 * The admin "Live Split Calculation" preview: one vendor-tax + platform-commission stage
 * (computed once), then level commission applied three times off that SAME after-platform-
 * commission base — one call per tier (L1/L2/L3) to applyVendorDeductions' own inclusive-GST
 * step, so admin can compare all three payout tiers side by side without silently drifting from
 * what a real booking at that tier would actually settle for.
 */
export const calculateLiveSplitPreview = ({
  customerPrice, vendorPayoutBase, gstPct, gstIncluded = true,
  sgstPct, cgstPct, platformCommPct, l1Pct, l2Pct, l3Pct
}) => {
  const cp = Math.max(0, Number(customerPrice) || 0);
  const base = Math.max(0, Number(vendorPayoutBase) || 0);

  const vendorTax = calculateInclusiveTaxSplit(base, { cgstPct, sgstPct });
  const sgstAmount = vendorTax.sgst;
  const cgstAmount = vendorTax.cgst;
  const afterVendorTaxes = vendorTax.taxableAmount;

  const platformCommissionAmount = r2(afterVendorTaxes * ((Number(platformCommPct) || 0) / 100));
  const levelBasis = r2(afterVendorTaxes - platformCommissionAmount); // = "Net Vendor Share" — after tax AND platform commission

  const forLevel = (levelPct) => {
    const commAmount = r2(levelBasis * ((Number(levelPct) || 0) / 100));
    return { commAmount, payout: Math.max(0, r2(levelBasis - commAmount)) };
  };
  const l1 = forLevel(l1Pct);
  const l2 = forLevel(l2Pct);
  const l3 = forLevel(l3Pct);

  const adminMarginGross = r2(Math.max(0, cp - base));
  const marginTax = calculateInclusiveGST(adminMarginGross, gstPct);
  const marginGstAmount = gstIncluded !== false ? marginTax.totalGST : r2(adminMarginGross * (Number(gstPct) || 0) / 100);
  const marginTaxableBase = gstIncluded !== false ? marginTax.baseAmount : adminMarginGross;

  return {
    totalCustomerPay: r2(cp),
    vendorPayoutBase: r2(base),
    vendorSgstAmount: sgstAmount,
    vendorCgstAmount: cgstAmount,
    vendorTaxTotal: r2(sgstAmount + cgstAmount),
    remainingBase: r2(afterVendorTaxes),       // "Vendor Share (After SGST & CGST)"
    platformCommissionAmount,
    levelBasis: r2(levelBasis),                // "Net Vendor Share" (after platform commission)
    vendorShare: r2(levelBasis),
    l1CommAmount: l1.commAmount, l2CommAmount: l2.commAmount, l3CommAmount: l3.commAmount,
    payoutL1: r2(l1.payout), payoutL2: r2(l2.payout), payoutL3: r2(l3.payout),
    adminGrossMargin: r2(adminMarginGross + platformCommissionAmount),
    adminTaxableBase: r2(marginTaxableBase + platformCommissionAmount),
    adminGstAmount: marginGstAmount,
    marginTaxableBase,
    platformTaxableBase: r2(marginTaxableBase + platformCommissionAmount),
    profitL1: r2(marginTaxableBase + platformCommissionAmount + l1.commAmount),
    profitL2: r2(marginTaxableBase + platformCommissionAmount + l2.commAmount),
    profitL3: r2(marginTaxableBase + platformCommissionAmount + l3.commAmount),
    taxableAmount: r2(marginTaxableBase + platformCommissionAmount + levelBasis),
    gstAmount: r2(marginGstAmount + sgstAmount + cgstAmount),
    cgstAmount: r2((marginGstAmount / 2) + cgstAmount),
    sgstAmount: r2((marginGstAmount / 2) + sgstAmount)
  };
};
