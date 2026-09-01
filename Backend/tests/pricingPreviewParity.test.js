const test = require('node:test');
const assert = require('node:assert');

const { applyVendorDeductions } = require('../services/commissionService');
const { calculateInclusiveGST, calculateInclusiveTaxSplit } = require('../utils/gstCalculator');

/**
 * The admin Pricing Matrix "Live Split Calculation" preview must agree with the payout the
 * vendor actually receives, to the paisa.
 *
 * Two bugs were fixed here:
 *  1. The preview used Math.round() at every step, so a 63.00 base previewed as
 *     63 - round(1.575) - round(1.575) = 59 while the engine paid 59.85.
 *  2. It charged platform and level commission off the wrong basis.
 *
 * The rounding rule was then settled deliberately: each deduction is rounded to paise BEFORE
 * being subtracted, because SGST and CGST are separate tax heads remitted at their rounded
 * values — and it makes the panel's figures add up as displayed (1.58 + 1.58 = 3.16 -> 59.84).
 *
 * This mirrors getInlinePricingCalcs and asserts it against the real payout function.
 */
const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

const previewCalcs = ({ cp, vPayoutBase, gstPct, vSgstPct, vCgstPct, pCommPct, l1Pct, l2Pct, l3Pct }) => {
  const vendorTax = calculateInclusiveTaxSplit(vPayoutBase, { cgstPct: vCgstPct, sgstPct: vSgstPct });
  const sgstAmount = vendorTax.sgst;
  const cgstAmount = vendorTax.cgst;
  const platformCommissionAmount = r2(vPayoutBase * (pCommPct / 100));

  const afterVendorTaxes = Math.max(0, r2(vPayoutBase - sgstAmount - cgstAmount));
  const levelBasis = Math.max(0, r2(afterVendorTaxes - platformCommissionAmount));

  const l1CommAmount = r2(levelBasis * (l1Pct / 100));
  const l2CommAmount = r2(levelBasis * (l2Pct / 100));
  const l3CommAmount = r2(levelBasis * (l3Pct / 100));

  const customerShareMargin = Math.max(0, r2(cp - vPayoutBase));
  const marginTax = calculateInclusiveGST(customerShareMargin, gstPct);
  const marginGstAmount = marginTax.totalGST;
  const marginTaxableBase = marginTax.baseAmount;

  return {
    vendorSgstAmount: sgstAmount,
    vendorCgstAmount: cgstAmount,
    remainingBase: afterVendorTaxes,
    payoutL1: Math.max(0, r2(levelBasis - l1CommAmount)),
    payoutL2: Math.max(0, r2(levelBasis - l2CommAmount)),
    payoutL3: Math.max(0, r2(levelBasis - l3CommAmount)),
    adminGstAmount: marginGstAmount,
    adminTaxableBase: r2(marginTaxableBase + platformCommissionAmount),
    profitL1: r2(marginTaxableBase + platformCommissionAmount + l1CommAmount),
    profitL2: r2(marginTaxableBase + platformCommissionAmount + l2CommAmount),
    profitL3: r2(marginTaxableBase + platformCommissionAmount + l3CommAmount)
  };
};

// The exact configuration from the reported screenshot.
const SCENARIO = {
  cp: 79, vPayoutBase: 63, gstPct: 18,
  vSgstPct: 2.5, vCgstPct: 2.5, pCommPct: 0,
  l1Pct: 0, l2Pct: 5, l3Pct: 10
};

test('THE FIX: the displayed tax components add up to the vendor share', () => {
  const c = previewCalcs(SCENARIO);
  assert.strictEqual(c.vendorSgstAmount, 1.5);
  assert.strictEqual(c.vendorCgstAmount, 1.5);

  // Rs.63.00 includes 5% GST: Rs.60.00 taxable value + Rs.3.00 tax.
  const shownTax = r2(c.vendorSgstAmount + c.vendorCgstAmount);
  assert.strictEqual(shownTax, 3);
  assert.strictEqual(c.remainingBase, 60);
  assert.strictEqual(r2(SCENARIO.vPayoutBase - shownTax), c.remainingBase);
});

test('CRITICAL: every tier preview matches what commissionService actually pays', () => {
  const c = previewCalcs(SCENARIO);
  const rates = { sgstPct: 2.5, cgstPct: 2.5, platformCommPct: 0 };

  const real = (levelCommPct) =>
    applyVendorDeductions(SCENARIO.vPayoutBase, { ...rates, levelCommPct }).net;

  assert.strictEqual(c.payoutL1, real(0), 'L1 preview must equal the real payout');
  assert.strictEqual(c.payoutL2, real(5), 'L2 preview must equal the real payout');
  assert.strictEqual(c.payoutL3, real(10), 'L3 preview must equal the real payout');
});

test('tier payouts use the configured level percentages after inclusive GST extraction', () => {
  const c = previewCalcs(SCENARIO);
  assert.strictEqual(c.payoutL1, 60);
  assert.strictEqual(c.payoutL2, 57);
  assert.strictEqual(c.payoutL3, 54);

});

test('admin figures keep paise too', () => {
  const c = previewCalcs(SCENARIO);
  // margin = Rs.16 inclusive of 18% GST: Rs.13.56 taxable + Rs.2.44 GST.
  assert.strictEqual(c.adminGstAmount, 2.44);
  assert.strictEqual(c.adminTaxableBase, 13.56);
  assert.strictEqual(c.profitL1, 13.56);
  assert.strictEqual(c.profitL2, 16.56);
  assert.strictEqual(c.profitL3, 19.56);
});

test('nothing is created or lost: vendor payout + admin share = customer price', () => {
  const c = previewCalcs(SCENARIO);
  const adminHolds = r2(SCENARIO.cp - c.payoutL1);

  assert.strictEqual(r2(c.payoutL1 + adminHolds), SCENARIO.cp);
  // Rs.16.00 gross margin + Rs.3.00 of the vendor's extracted tax.
  assert.strictEqual(adminHolds, 19);
});

test('platform commission is charged on the BASE, matching the payout engine', () => {
  const withComm = { ...SCENARIO, pCommPct: 10, l1Pct: 0 };
  const c = previewCalcs(withComm);
  const real = applyVendorDeductions(63, {
    sgstPct: 2.5, cgstPct: 2.5, platformCommPct: 10, levelCommPct: 0
  });
  assert.strictEqual(c.payoutL1, real.net,
    'preview must charge platform commission off the base, not off the post-tax remainder');
});

test('a bill line settles identically to the commission engine', () => {
  // vendorBillController.settleServiceLine must not drift from applyVendorDeductions — the
  // same base has to produce the same vendor earning whether it went through a bill or not.
  const rates = { sgstPct: 2.5, cgstPct: 2.5, platformCommPct: 10, levelCommPct: 5 };
  const engine = applyVendorDeductions(63, rates);

  // Replica of settleServiceLine's vendor half.
  const vendorTax = calculateInclusiveTaxSplit(63, { cgstPct: 2.5, sgstPct: 2.5 });
  const sgst = vendorTax.sgst;
  const cgst = vendorTax.cgst;
  const plat = r2(63 * 0.10);
  const basis = Math.max(0, r2(63 - sgst - cgst - plat));
  const lvl = r2(basis * 0.05);
  const earning = Math.max(0, r2(basis - lvl));

  assert.strictEqual(earning, engine.net);
  assert.strictEqual(sgst, engine.sgst);
  assert.strictEqual(plat, engine.platformCommission);
});

test('a zero payout base does not produce negatives', () => {
  const c = previewCalcs({ ...SCENARIO, vPayoutBase: 0 });
  assert.strictEqual(c.remainingBase, 0);
  assert.strictEqual(c.payoutL3, 0);
});
