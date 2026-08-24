const test = require('node:test');
const assert = require('node:assert');

const { calculateMinCartCharge } = require('../utils/minCartPricing');

test('cart below the category minimum is billed at its own actual total plus the flat service charge', () => {
  // Electricity example from the spec: minimum ₹150, service charge ₹100, cart at ₹140.
  const r = calculateMinCartCharge({ cartTotal: 140, minCartAmount: 150, minCartServiceCharge: 100 });
  assert.strictEqual(r.applies, true);
  assert.strictEqual(r.serviceCharge, 100); // never topped up to the minimum — cart stays at its own ₹140
});

test('cart at or above the minimum is billed at its own total, no charge', () => {
  const atMinimum = calculateMinCartCharge({ cartTotal: 150, minCartAmount: 150, minCartServiceCharge: 100 });
  assert.deepStrictEqual(atMinimum, { applies: false, serviceCharge: 0 });

  const aboveMinimum = calculateMinCartCharge({ cartTotal: 350, minCartAmount: 150, minCartServiceCharge: 100 });
  assert.deepStrictEqual(aboveMinimum, { applies: false, serviceCharge: 0 });
});

test('minCartAmount of 0 disables the feature for that category regardless of cart size', () => {
  const r = calculateMinCartCharge({ cartTotal: 10, minCartAmount: 0, minCartServiceCharge: 100 });
  assert.deepStrictEqual(r, { applies: false, serviceCharge: 0 });
});

test('a category with a minimum but no service charge applies with zero fee', () => {
  const r = calculateMinCartCharge({ cartTotal: 100, minCartAmount: 120, minCartServiceCharge: 0 });
  assert.strictEqual(r.applies, true);
  assert.strictEqual(r.serviceCharge, 0);
});

test('missing/garbage cart totals are treated as zero, so the charge still applies against a real minimum', () => {
  for (const bad of [null, undefined, NaN, -50]) {
    const r = calculateMinCartCharge({ cartTotal: bad, minCartAmount: 150, minCartServiceCharge: 100 });
    assert.strictEqual(r.applies, true, `cartTotal ${bad} should be treated as 0, which is below the minimum`);
    assert.strictEqual(r.serviceCharge, 100);
  }
});

test('whole example from the spec: Electricity ₹140 cart (min ₹150) + ₹100 charge = ₹240', () => {
  const r = calculateMinCartCharge({ cartTotal: 140, minCartAmount: 150, minCartServiceCharge: 100 });
  const finalAmount = 140 + r.serviceCharge;
  assert.strictEqual(finalAmount, 240);
});

test('whole example from the spec: Carpenter ₹100 cart (min ₹120) + ₹70 charge = ₹170', () => {
  const r = calculateMinCartCharge({ cartTotal: 100, minCartAmount: 120, minCartServiceCharge: 70 });
  const finalAmount = 100 + r.serviceCharge;
  assert.strictEqual(finalAmount, 170);
});

test('multi-category cart: each category checked independently, never against the combined total', () => {
  // Electricity ₹100 (min ₹150) and Carpenter ₹100 (min ₹120) — combined ₹200 must NOT waive
  // either category's own charge.
  const electricity = calculateMinCartCharge({ cartTotal: 100, minCartAmount: 150, minCartServiceCharge: 100 });
  const carpenter = calculateMinCartCharge({ cartTotal: 100, minCartAmount: 120, minCartServiceCharge: 70 });
  assert.strictEqual(electricity.applies, true);
  assert.strictEqual(carpenter.applies, true);
});
