const test = require('node:test');
const assert = require('node:assert');

const { calculateMinCartCharge } = require('../utils/minCartPricing');

test('cart below the category minimum is billed at the minimum plus the flat service charge', () => {
  // Electrician example from the spec: minimum ₹200, service charge ₹40, cart at ₹150.
  const r = calculateMinCartCharge({ cartTotal: 150, minCartAmount: 200, minCartServiceCharge: 40 });
  assert.strictEqual(r.applies, true);
  assert.strictEqual(r.effectiveBase, 200); // billed as the minimum itself, not 150 + a separate top-up
  assert.strictEqual(r.serviceCharge, 40);
});

test('cart at or above the minimum is billed at its own total, no charge', () => {
  const atMinimum = calculateMinCartCharge({ cartTotal: 200, minCartAmount: 200, minCartServiceCharge: 40 });
  assert.deepStrictEqual(atMinimum, { applies: false, effectiveBase: 200, serviceCharge: 0 });

  const aboveMinimum = calculateMinCartCharge({ cartTotal: 350, minCartAmount: 200, minCartServiceCharge: 40 });
  assert.deepStrictEqual(aboveMinimum, { applies: false, effectiveBase: 350, serviceCharge: 0 });
});

test('minCartAmount of 0 disables the feature for that category regardless of cart size', () => {
  const r = calculateMinCartCharge({ cartTotal: 10, minCartAmount: 0, minCartServiceCharge: 40 });
  assert.deepStrictEqual(r, { applies: false, effectiveBase: 10, serviceCharge: 0 });
});

test('a category with a minimum but no service charge still bills at the minimum, just no fee', () => {
  const r = calculateMinCartCharge({ cartTotal: 150, minCartAmount: 200, minCartServiceCharge: 0 });
  assert.strictEqual(r.applies, true);
  assert.strictEqual(r.effectiveBase, 200);
  assert.strictEqual(r.serviceCharge, 0);
});

test('missing/garbage cart totals are treated as zero, never as NaN or a negative base', () => {
  for (const bad of [null, undefined, NaN, -50]) {
    const r = calculateMinCartCharge({ cartTotal: bad, minCartAmount: 200, minCartServiceCharge: 40 });
    assert.strictEqual(r.effectiveBase, 200, `cartTotal ${bad} should be treated as 0`);
    assert.strictEqual(r.serviceCharge, 40);
  }
});

test('whole example from the spec: instant booking totals 200 + 40 + 99, slot booking totals 200 + 40', () => {
  const INSTANT_MARKUP = 99; // matches Settings.instantBookingMarkup default
  const r = calculateMinCartCharge({ cartTotal: 150, minCartAmount: 200, minCartServiceCharge: 40 });

  const instantGrandTotal = r.effectiveBase + r.serviceCharge + INSTANT_MARKUP;
  const slotGrandTotal = r.effectiveBase + r.serviceCharge;

  assert.strictEqual(instantGrandTotal, 200 + 40 + 99);
  assert.strictEqual(slotGrandTotal, 200 + 40);
});
