const test = require('node:test');
const assert = require('node:assert');

const { applyVendorDeductions, sumDeductions, splitMarginGst } = require('../services/commissionService');

const RATES = { sgstPct: 2.5, cgstPct: 2.5, platformCommPct: 10, levelCommPct: 20 };

test('vendor deduction pipeline applies SGST, CGST, platform and level commission in order', () => {
  const d = applyVendorDeductions(600, RATES);

  assert.strictEqual(d.base, 600);
  assert.strictEqual(d.sgst, 15);                 // 600 * 2.5%
  assert.strictEqual(d.cgst, 15);                 // 600 * 2.5%
  assert.strictEqual(d.platformCommission, 60);   // 600 * 10%
  // level basis = 600 - 15 - 15 - 60 = 510, level commission = 510 * 20% = 102
  assert.strictEqual(d.levelCommission, 102);
  assert.strictEqual(d.net, 408);
});

test('CRITICAL: the instant share goes through the identical pipeline as the service base', () => {
  // The bug: instantShare used to be added to vendorShare *after* the deductions, so it
  // escaped SGST/CGST/commission entirely while the service base paid all four.
  const instant = applyVendorDeductions(50, RATES);

  assert.strictEqual(instant.sgst, 1.25);               // 50 * 2.5%
  assert.strictEqual(instant.cgst, 1.25);               // 50 * 2.5%
  assert.strictEqual(instant.platformCommission, 5);    // 50 * 10%
  // level basis = 50 - 1.25 - 1.25 - 5 = 42.50, level commission = 42.50 * 20% = 8.50
  assert.strictEqual(instant.levelCommission, 8.5);
  assert.strictEqual(instant.net, 34);

  assert.notStrictEqual(instant.net, 50, 'instant share must no longer pass through untaxed');
});

test('deduction rates are proportional between the two bases', () => {
  const service = applyVendorDeductions(600, RATES);
  const instant = applyVendorDeductions(50, RATES);

  // Same effective take-home ratio regardless of which base the money came from.
  const serviceRatio = service.net / service.base;
  const instantRatio = instant.net / instant.base;
  assert.ok(
    Math.abs(serviceRatio - instantRatio) < 1e-9,
    `service ${serviceRatio} vs instant ${instantRatio} must match`
  );
});

test('sumDeductions totals every line', () => {
  const totals = sumDeductions(applyVendorDeductions(600, RATES), applyVendorDeductions(50, RATES));

  assert.strictEqual(totals.base, 650);
  assert.strictEqual(totals.sgst, 16.25);
  assert.strictEqual(totals.cgst, 16.25);
  assert.strictEqual(totals.platformCommission, 65);
  assert.strictEqual(totals.levelCommission, 110.5);
  assert.strictEqual(totals.net, 442);
});

test('a zero instant share leaves non-instant bookings unchanged', () => {
  const none = applyVendorDeductions(0, RATES);
  assert.deepStrictEqual(
    { ...none },
    { base: 0, sgst: 0, cgst: 0, platformCommission: 0, levelCommission: 0, net: 0 }
  );

  const service = applyVendorDeductions(600, RATES);
  const totals = sumDeductions(service, none);
  assert.strictEqual(totals.net, service.net, 'non-instant payout must be untouched');
});

test('negative or missing bases are clamped rather than producing negative payouts', () => {
  for (const bad of [-100, null, undefined, NaN]) {
    const d = applyVendorDeductions(bad, RATES);
    assert.strictEqual(d.net, 0, `base ${bad} must clamp to 0`);
    assert.ok(d.sgst >= 0 && d.cgst >= 0);
  }
});

test('admin still pays GST on its own margin', () => {
  const { gst, net } = splitMarginGst(449, 18, true);
  assert.strictEqual(gst, 80.82);
  assert.strictEqual(net, 368.18);
});

test('whole-booking split: vendor + admin margin + withheld amounts reconcile to the total', () => {
  const amount = 1099;        // 1000 service + 99 instant markup
  const basePayout = 600;
  const instantShare = 50;

  const service = applyVendorDeductions(basePayout, RATES);
  const instant = applyVendorDeductions(instantShare, RATES);
  const totals = sumDeductions(service, instant);

  const vendorShare = totals.net;                        // 442
  const adminCommission = amount - vendorShare;          // 657
  const adminMarginGross = amount - basePayout - instantShare; // 449

  // Everything admin ends up holding: its own margin, plus what it withheld from the vendor.
  const withheldFromVendor = totals.sgst + totals.cgst + totals.platformCommission + totals.levelCommission;
  assert.strictEqual(Number((adminMarginGross + withheldFromVendor).toFixed(2)), adminCommission);

  // And nothing is created or lost.
  assert.strictEqual(Number((vendorShare + adminCommission).toFixed(2)), amount);
});
