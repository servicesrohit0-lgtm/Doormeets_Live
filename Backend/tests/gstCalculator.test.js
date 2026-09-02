const test = require('node:test');
const assert = require('node:assert');

const { calculateGST, calculateInclusiveGST, calculateInclusiveTaxSplit } = require('../utils/gstCalculator');

test('extracts 18% GST from an inclusive amount', () => {
  const result = calculateInclusiveGST(100, 18);

  assert.deepStrictEqual(result, {
    baseAmount: 84.74,
    gstPercent: 18,
    cgst: 7.63,
    sgst: 7.63,
    igst: 0,
    totalGST: 15.26,
    totalAmount: 100
  });
  assert.strictEqual(result.baseAmount + result.totalGST, result.totalAmount);
  assert.strictEqual(result.cgst + result.sgst, result.totalGST);
});

test('keeps the existing exclusive-tax calculation unchanged', () => {
  const result = calculateGST(100, 18);

  assert.strictEqual(result.baseAmount, 100);
  assert.strictEqual(result.totalGST, 18);
  assert.strictEqual(result.totalAmount, 118);
});

test('extracts vendor CGST and SGST from a Rs.800 GST-inclusive payout share', () => {
  const result = calculateInclusiveTaxSplit(800, { cgstPct: 2.5, sgstPct: 2.5 });

  assert.deepStrictEqual(result, {
    taxableAmount: 761.9,
    totalTax: 38.1,
    cgst: 19.05,
    sgst: 19.05,
    totalAmount: 800
  });
});
