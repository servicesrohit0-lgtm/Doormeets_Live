const test = require('node:test');
const assert = require('node:assert');

const { resolvePricingRow } = require('../utils/pricingResolver');

/**
 * One PricingConfig row must be chosen the same way everywhere money is derived: the fee quoted
 * in the vendor pop-up, the fee charged on accept, the payout at completion, and the admin
 * earnings report.
 *
 * The bug: four of those sites branched on `booking.cityId` / `p.cityId`. Neither field exists
 * on Booking or PricingConfig, so the branch never matched and the fallback
 * `p => !p.cityId && !p.brandId` collapsed to "first row without a brand" — often another
 * zone's row, or a variant row. Zone pricing was ignored and a vendor could be quoted one
 * deduction and charged another.
 */
const row = (o) => ({ variantId: null, zoneId: null, brandId: null, vendorAcceptanceFee: 0, ...o });

const INDORE = 'zoneIndore';
const DEWAS = 'zoneDewas';
const BRAND = 'brandHavells';
const VARIANT = 'variantKitchen';

test('THE BUG: a zone-specific row is chosen over another zone and over global', () => {
  const rows = [
    row({ zoneId: DEWAS, vendorAcceptanceFee: 10 }),
    row({ zoneId: INDORE, vendorAcceptanceFee: 20 }),
    row({ vendorAcceptanceFee: 30 })
  ];
  assert.strictEqual(resolvePricingRow(rows, { zoneId: INDORE }).vendorAcceptanceFee, 20);
  assert.strictEqual(resolvePricingRow(rows, { zoneId: DEWAS }).vendorAcceptanceFee, 10);
});

test('REGRESSION: the old cityId-based lookup picked the wrong row', () => {
  const rows = [
    row({ zoneId: DEWAS, vendorAcceptanceFee: 10 }),
    row({ zoneId: INDORE, vendorAcceptanceFee: 20 })
  ];
  // What the old code did: cityId never matched, no zone branch existed, so it fell to
  // "first row without a brand" -> Dewas, for an Indore booking.
  const oldPick = rows.find(p => !p.cityId && !p.brandId) || rows[0];
  assert.strictEqual(oldPick.vendorAcceptanceFee, 10, 'old logic picked Dewas');
  assert.strictEqual(resolvePricingRow(rows, { zoneId: INDORE }).vendorAcceptanceFee, 20);
});

test('a zone with no row falls back to global, never to another zone', () => {
  const rows = [
    row({ zoneId: INDORE, vendorAcceptanceFee: 20 }),
    row({ vendorAcceptanceFee: 30 })
  ];
  assert.strictEqual(resolvePricingRow(rows, { zoneId: DEWAS }).vendorAcceptanceFee, 30);
});

test('a booked variant beats any base-service row', () => {
  const rows = [
    row({ zoneId: INDORE, vendorAcceptanceFee: 20 }),
    row({ variantId: VARIANT, zoneId: INDORE, vendorAcceptanceFee: 50 })
  ];
  const booking = {
    zoneId: INDORE,
    bookedItems: [{ selectedVariants: [{ variantId: VARIANT, quantity: 1 }] }]
  };
  assert.strictEqual(resolvePricingRow(rows, booking).vendorAcceptanceFee, 50);
});

test('a variant row is never used for a booking without that variant', () => {
  const rows = [
    row({ variantId: VARIANT, zoneId: INDORE, vendorAcceptanceFee: 50 }),
    row({ zoneId: INDORE, vendorAcceptanceFee: 20 })
  ];
  assert.strictEqual(resolvePricingRow(rows, { zoneId: INDORE }).vendorAcceptanceFee, 20);
});

test('a base-service row is never substituted for an unpriced variant of another zone', () => {
  const rows = [row({ variantId: VARIANT, zoneId: DEWAS, vendorAcceptanceFee: 50 })];
  const booking = {
    zoneId: INDORE,
    bookedItems: [{ selectedVariants: [{ variantId: VARIANT, quantity: 1 }] }]
  };
  // No Indore row and no global variant row -> falls through to base rows, of which there are
  // none, so nothing is returned rather than borrowing Dewas pricing.
  assert.strictEqual(resolvePricingRow(rows, booking), null);
});

test('brand-specific rows are used when no zone row exists', () => {
  const rows = [
    row({ brandId: BRAND, vendorAcceptanceFee: 40 }),
    row({ vendorAcceptanceFee: 30 })
  ];
  assert.strictEqual(resolvePricingRow(rows, { zoneId: INDORE, brandId: BRAND }).vendorAcceptanceFee, 40);
  assert.strictEqual(resolvePricingRow(rows, { zoneId: INDORE }).vendorAcceptanceFee, 30);
});

test('all three variant line shapes resolve', () => {
  const rows = [row({ variantId: VARIANT, zoneId: INDORE, vendorAcceptanceFee: 50 })];
  const shapes = [
    { selectedVariants: [{ variantId: VARIANT, quantity: 1 }] },
    { variantIds: [VARIANT] },
    { variantId: VARIANT }
  ];
  for (const item of shapes) {
    assert.strictEqual(
      resolvePricingRow(rows, { zoneId: INDORE, bookedItems: [item] })?.vendorAcceptanceFee,
      50
    );
  }
});

test('an empty or missing pricing list returns null, not a crash', () => {
  assert.strictEqual(resolvePricingRow([], { zoneId: INDORE }), null);
  assert.strictEqual(resolvePricingRow(null, { zoneId: INDORE }), null);
  assert.strictEqual(resolvePricingRow([row({})], null).vendorAcceptanceFee, 0);
});

test('a booking with no zone still resolves to a global row', () => {
  const rows = [row({ zoneId: INDORE, vendorAcceptanceFee: 20 }), row({ vendorAcceptanceFee: 30 })];
  assert.strictEqual(resolvePricingRow(rows, {}).vendorAcceptanceFee, 30);
});

/**
 * A PricingConfig row prices ONE unit, but booking.basePrice already covers every unit booked
 * (userBookingController's totalServiceValue sums price × quantity). Any payout derived from a
 * row's per-unit vendorPayoutBase must be scaled the same way.
 *
 * The bug: the base-service branch in the bill generator, the commission engine, the accept-time
 * share preview and the self-job settlement all assigned `pricing.vendorPayoutBase` raw. A
 * customer booking the same service twice paid for two units while the vendor was paid for one,
 * and the missing unit silently became admin margin (and, on a cash job, dues the vendor still
 * owed). Packages, variants and catalog add-ons all multiplied already — this was the last leak.
 */
const { bookedQuantityForRow } = require('../utils/pricingResolver');

test('THE BUG: a base-service row is scaled by the booked quantity', () => {
  const booking = { bookedItems: [{ card: { title: 'Channel Repair' }, quantity: 2 }] };
  assert.strictEqual(bookedQuantityForRow(booking, row({})), 2);
  // ₹151/unit against a 2-unit ₹378 customer total is ₹302 to the vendor, not ₹151.
  assert.strictEqual(151 * bookedQuantityForRow(booking, row({})), 302);
});

test('quantities sum across every booked line for a base-service row', () => {
  const booking = { bookedItems: [{ quantity: 2 }, { quantity: 3 }, {}] };
  assert.strictEqual(bookedQuantityForRow(booking, row({})), 6);
});

test('a variant row counts only its own lines, at per-variant x line quantity', () => {
  const other = 'variantBathroom';
  const booking = {
    bookedItems: [
      { quantity: 2, selectedVariants: [{ variantId: VARIANT, quantity: 3 }] },
      { quantity: 5, selectedVariants: [{ variantId: other, quantity: 1 }] }
    ]
  };
  assert.strictEqual(bookedQuantityForRow(booking, row({ variantId: VARIANT })), 6);
  assert.strictEqual(bookedQuantityForRow(booking, row({ variantId: other })), 5);
});

test('legacy variant line shapes are counted', () => {
  assert.strictEqual(
    bookedQuantityForRow({ bookedItems: [{ quantity: 4, variantIds: [VARIANT] }] }, row({ variantId: VARIANT })),
    4
  );
  assert.strictEqual(
    bookedQuantityForRow({ bookedItems: [{ variantId: VARIANT }] }, row({ variantId: VARIANT })),
    1
  );
});

test('missing quantity information never zeroes a payout', () => {
  assert.strictEqual(bookedQuantityForRow({ bookedItems: [] }, row({})), 1);
  assert.strictEqual(bookedQuantityForRow({}, row({})), 1);
  assert.strictEqual(bookedQuantityForRow(null, null), 1);
  // A variant row with no matching line must not wipe the payout out either.
  assert.strictEqual(bookedQuantityForRow({ bookedItems: [{ quantity: 2 }] }, row({ variantId: VARIANT })), 1);
});
