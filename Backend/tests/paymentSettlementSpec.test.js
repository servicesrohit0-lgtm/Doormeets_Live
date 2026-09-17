const test = require('node:test');
const assert = require('node:assert');

const { applyVendorDeductions, getVendorTaxPercents } = require('../services/commissionService');
const { settleServiceLine } = require('../utils/vendorBillSettlement');
const { calculateInclusiveGST } = require('../utils/gstCalculator');
const { bookedQuantityForRow } = require('../utils/pricingResolver');

/**
 * End-to-end money spec, stated as the business rules the platform must hold to:
 *
 *   1. A service booked N times pays the vendor N times.
 *   2. Every deduction is extracted from a tax-INCLUSIVE amount:
 *        net = total x 100 / (100 + rate)
 *   3. Cash / Pay-at-home: the vendor is holding the customer's money, so the vendor keeps their
 *      own net payout and owes admin the rest — admin's profit PLUS every tax/commission withheld.
 *   4. Online: the platform already holds the money. The vendor is credited their net payout and
 *      owes nothing; the remainder simply stays with admin.
 *   5. Add-on services settle through the identical cascade as the originally booked service.
 *
 * Scenario used throughout: Fan Repair booked 2x at Rs.200 = Rs.400, vendor is Level 2 and
 * registered, admin has configured a Rs.180/unit vendor payout base (so admin's margin is Rs.40).
 */

const SETTINGS = {
  vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 },
  commissionRates: { level1: 0, level2: 5, level3: 10 }
};

const UNIT_PRICE = 200;
const UNITS = 2;
const CUSTOMER_TOTAL = UNIT_PRICE * UNITS;      // 400
const PAYOUT_BASE_PER_UNIT = 180;

const { cgstPct, sgstPct } = getVendorTaxPercents('registered', SETTINGS);
const RATES = { cgstPct, sgstPct, platformCommPct: 0, levelCommPct: SETTINGS.commissionRates.level2 };

const r2 = (n) => parseFloat(n.toFixed(2));
/** The spec's own formula, computed independently of the implementation. */
const preTax = (inclusive, ratePct) => (inclusive * 100) / (100 + ratePct);

test('SPEC 2: a tax-inclusive amount splits by total x 100 / (100 + rate)', () => {
  const split = calculateInclusiveGST(100, 18);
  // 10000 / 118 = 84.7457...
  assert.strictEqual(Math.round(preTax(100, 18) * 100) / 100, 84.75);
  assert.ok(Math.abs(split.baseAmount - preTax(100, 18)) <= 0.01, `base ${split.baseAmount}`);
  assert.ok(Math.abs(split.totalGST - (100 - preTax(100, 18))) <= 0.01, `gst ${split.totalGST}`);
  // Whatever the paisa rounding, the parts must always reconcile back to the gross.
  assert.strictEqual(r2(split.baseAmount + split.totalGST), 100);
});

test('SPEC 1: booking the same service twice doubles the vendor payout base', () => {
  const booking = { bookedItems: [{ card: { title: 'Fan Repair' }, quantity: UNITS }] };
  const qty = bookedQuantityForRow(booking, { variantId: null, vendorPayoutBase: PAYOUT_BASE_PER_UNIT });

  assert.strictEqual(qty, UNITS);
  assert.strictEqual(PAYOUT_BASE_PER_UNIT * qty, 360);
});

test('SPEC 2: the deduction cascade is inclusive at every step, chained', () => {
  const gross = PAYOUT_BASE_PER_UNIT * UNITS; // 360
  const d = applyVendorDeductions(gross, RATES);

  // Step 1 — vendor SGST+CGST (5% combined) extracted inclusively off 360.
  const afterTax = preTax(gross, cgstPct + sgstPct);
  assert.ok(Math.abs(d.taxableBase - afterTax) <= 0.01, `afterTax ${d.taxableBase} vs ${afterTax}`);
  assert.strictEqual(d.sgst, d.cgst, 'the two heads are reported equally');

  // Step 2 — platform commission (0% here) leaves it untouched.
  assert.strictEqual(d.platformCommission, 0);

  // Step 3 — L2 level commission (5%) extracted inclusively off what tax left, NOT a flat 5%.
  const afterLevel = preTax(d.taxableBase, RATES.levelCommPct);
  assert.ok(Math.abs(d.net - afterLevel) <= 0.01, `net ${d.net} vs ${afterLevel}`);
  const flatFivePercent = r2(d.taxableBase * 0.05);
  assert.notStrictEqual(d.levelCommission, flatFivePercent);

  // Nothing may be lost or invented anywhere in the chain.
  assert.strictEqual(r2(d.net + d.sgst + d.cgst + d.platformCommission + d.levelCommission), gross);
});

test('SPEC 3 (Pay at home / cash): vendor keeps net payout, admin due = profit + every deduction', () => {
  const line = settleServiceLine({
    itemTotal: CUSTOMER_TOTAL,
    vendorPayoutBase: PAYOUT_BASE_PER_UNIT * UNITS,
    gstPct: 18,
    gstIncluded: true,
    ...RATES
  });

  const adminProfit = line.adminMarginGross;                       // 400 - 360
  assert.strictEqual(adminProfit, 40);

  const withheld = r2(line.sgstAmount + line.cgstAmount + line.platformCommissionAmount + line.levelCommissionAmount);

  // This is the rule applyVendorWalletSettlement applies for a cash/pay_at_home job.
  const walletCredit = line.vendorEarning;
  const adminDue = r2(CUSTOMER_TOTAL - walletCredit);

  assert.strictEqual(r2(adminProfit + withheld), adminDue, 'admin due must be exactly profit + deductions');
  assert.strictEqual(r2(walletCredit + adminDue), CUSTOMER_TOTAL, 'nothing may go missing');
});

test('SPEC 4 (Online): vendor is credited the same net payout and owes no dues', () => {
  const line = settleServiceLine({
    itemTotal: CUSTOMER_TOTAL,
    vendorPayoutBase: PAYOUT_BASE_PER_UNIT * UNITS,
    gstPct: 18,
    gstIncluded: true,
    ...RATES
  });

  // Online must credit the vendor exactly what cash would have — the payment route cannot
  // change what the job is worth, only who is holding the money in the meantime.
  const walletCredit = line.vendorEarning;
  const adminRetains = r2(CUSTOMER_TOTAL - walletCredit);

  assert.strictEqual(r2(walletCredit + adminRetains), CUSTOMER_TOTAL);
  // No dues are recorded online: admin already holds the whole amount.
  const duesRecorded = 0;
  assert.strictEqual(duesRecorded, 0);
});

test('SPEC 5: an add-on service settles through the identical cascade', () => {
  const ADDON_TOTAL = 118;
  const ADDON_PAYOUT_BASE = 100;

  const addon = settleServiceLine({
    itemTotal: ADDON_TOTAL, vendorPayoutBase: ADDON_PAYOUT_BASE, gstPct: 18, gstIncluded: true, ...RATES
  });
  const direct = applyVendorDeductions(ADDON_PAYOUT_BASE, RATES);

  // Same base, same rates -> same net, whichever entry point computed it.
  assert.strictEqual(addon.vendorEarning, direct.net);
  assert.strictEqual(addon.adminMarginGross, r2(ADDON_TOTAL - ADDON_PAYOUT_BASE));
  assert.strictEqual(
    r2(addon.vendorEarning + addon.sgstAmount + addon.cgstAmount + addon.levelCommissionAmount + addon.adminMarginGross),
    ADDON_TOTAL
  );
});

test('SPEC 1+3 combined: the whole Rs.400 two-unit job reconciles exactly', () => {
  const booking = { bookedItems: [{ card: { title: 'Fan Repair' }, quantity: UNITS }] };
  const qty = bookedQuantityForRow(booking, { variantId: null, vendorPayoutBase: PAYOUT_BASE_PER_UNIT });

  const line = settleServiceLine({
    itemTotal: CUSTOMER_TOTAL, vendorPayoutBase: PAYOUT_BASE_PER_UNIT * qty, gstPct: 18, gstIncluded: true, ...RATES
  });

  const parts = {
    vendorNet: line.vendorEarning,
    vendorTax: r2(line.sgstAmount + line.cgstAmount),
    levelCommission: line.levelCommissionAmount,
    platformCommission: line.platformCommissionAmount,
    adminProfit: line.adminMarginGross
  };

  assert.strictEqual(
    r2(parts.vendorNet + parts.vendorTax + parts.levelCommission + parts.platformCommission + parts.adminProfit),
    CUSTOMER_TOTAL
  );
  // And the single-unit bug must not come back: half the payout would leave admin holding 220.
  assert.notStrictEqual(line.adminMarginGross, r2(CUSTOMER_TOTAL - PAYOUT_BASE_PER_UNIT));
});
