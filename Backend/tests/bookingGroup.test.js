const test = require('node:test');
const assert = require('node:assert');

const {
  groupItemsByCategory,
  splitWalletAcrossGroups
} = require('../controllers/bookingControllers/bookingGroupController');

const SERVICES = [
  { _id: 'svcElec1', categoryId: 'catElectrician' },
  { _id: 'svcElec2', categoryId: 'catElectrician' },
  { _id: 'svcCarp1', categoryId: 'catCarpenter' }
];

const item = (serviceId, price, extra = {}) => ({ serviceId, price, quantity: 1, ...extra });

test('lines are bucketed by the category their Service actually belongs to', () => {
  const groups = groupItemsByCategory(
    [item('svcElec1', 149), item('svcCarp1', 259), item('svcElec2', 149)],
    SERVICES
  );

  assert.strictEqual(groups.length, 2, 'two distinct categories -> two bookings');

  const elec = groups.find((g) => g.categoryId === 'catElectrician');
  const carp = groups.find((g) => g.categoryId === 'catCarpenter');
  assert.strictEqual(elec.items.length, 2);
  assert.strictEqual(elec.subtotal, 298);
  assert.strictEqual(carp.items.length, 1);
  assert.strictEqual(carp.subtotal, 259);
});

test('CRITICAL: a spoofed categoryId on the line cannot split or merge real categories', () => {
  // Both lines really belong to Electrician; the client claims one is Carpenter. Grouping must
  // follow the Service documents, or the booking would be dispatched to a vendor who does not
  // cover the work.
  const groups = groupItemsByCategory(
    [
      item('svcElec1', 149, { categoryId: 'catCarpenter', categoryTitle: 'Carpenter' }),
      item('svcElec2', 149, { categoryId: 'catElectrician', categoryTitle: 'Electrician' })
    ],
    SERVICES
  );

  assert.strictEqual(groups.length, 1, 'both lines are really one category');
  assert.strictEqual(groups[0].categoryId, 'catElectrician');
  assert.strictEqual(groups[0].subtotal, 298);
});

test('quantity is honoured in each category subtotal', () => {
  const groups = groupItemsByCategory(
    [item('svcElec1', 149, { quantity: 3 }), item('svcCarp1', 259, { quantity: 2 })],
    SERVICES
  );
  assert.strictEqual(groups.find((g) => g.categoryId === 'catElectrician').subtotal, 447);
  assert.strictEqual(groups.find((g) => g.categoryId === 'catCarpenter').subtotal, 518);
});

test('card.price wins over the raw line price, matching createBooking totalServiceValue', () => {
  const groups = groupItemsByCategory([item('svcElec1', 999, { card: { price: 149 } })], SERVICES);
  assert.strictEqual(groups[0].subtotal, 149);
});

test('each category keeps its OWN pre-markdown total, so per-booking savings survive the split', () => {
  const groups = groupItemsByCategory(
    [
      item('svcElec1', 149, { originalPrice: 199 }),
      item('svcCarp1', 259, { originalPrice: 259 })
    ],
    SERVICES
  );

  const elec = groups.find((g) => g.categoryId === 'catElectrician');
  const carp = groups.find((g) => g.categoryId === 'catCarpenter');

  assert.strictEqual(elec.subtotal, 149);
  assert.strictEqual(elec.originalSubtotal, 199, 'the ₹50 markdown belongs to Electrician alone');
  assert.strictEqual(carp.subtotal, 259);
  assert.strictEqual(carp.originalSubtotal, 259, 'an undiscounted category shows no savings');
});

test('an originalPrice below the charged price never produces a negative discount', () => {
  const groups = groupItemsByCategory([item('svcElec1', 200, { originalPrice: 100 })], SERVICES);
  assert.ok(groups[0].originalSubtotal >= groups[0].subtotal);
});

test('a single-category cart produces exactly one group (delegates to the untouched path)', () => {
  const groups = groupItemsByCategory([item('svcElec1', 149), item('svcElec2', 149)], SERVICES);
  assert.strictEqual(groups.length, 1);
});

test('wallet is split proportionally and the shares add back to exactly the requested amount', () => {
  const groups = [{ subtotal: 298 }, { subtotal: 259 }];
  const shares = splitWalletAcrossGroups(100, groups);

  assert.strictEqual(shares.length, 2);
  assert.strictEqual(shares.reduce((a, b) => a + b, 0), 100, 'no paisa created or lost');
  assert.ok(shares[0] > shares[1], 'the bigger booking absorbs the bigger share');
});

test('rounding remainder lands on the last share rather than being lost', () => {
  // Three equal groups over 100 -> 33.33 each leaves a 0.01 remainder.
  const shares = splitWalletAcrossGroups(100, [{ subtotal: 10 }, { subtotal: 10 }, { subtotal: 10 }]);
  assert.strictEqual(parseFloat(shares.reduce((a, b) => a + b, 0).toFixed(2)), 100);
});

test('no wallet requested, or nothing to spend it on, yields all-zero shares', () => {
  assert.deepStrictEqual(splitWalletAcrossGroups(0, [{ subtotal: 100 }, { subtotal: 50 }]), [0, 0]);
  assert.deepStrictEqual(splitWalletAcrossGroups(50, [{ subtotal: 0 }, { subtotal: 0 }]), [0, 0]);
  assert.deepStrictEqual(splitWalletAcrossGroups(null, [{ subtotal: 100 }]), [0]);
});

test('a negative/garbage wallet request never turns into a credit', () => {
  assert.deepStrictEqual(splitWalletAcrossGroups(-500, [{ subtotal: 100 }, { subtotal: 100 }]), [0, 0]);
  assert.deepStrictEqual(splitWalletAcrossGroups(NaN, [{ subtotal: 100 }]), [0]);
});

test('the whole group never receives more wallet than was requested', () => {
  for (const requested of [1, 37.5, 299, 1000]) {
    const shares = splitWalletAcrossGroups(requested, [{ subtotal: 298 }, { subtotal: 259 }, { subtotal: 99 }]);
    const total = parseFloat(shares.reduce((a, b) => a + b, 0).toFixed(2));
    assert.strictEqual(total, requested, `requested ${requested} must be distributed exactly`);
    assert.ok(shares.every((s) => s >= 0), 'no negative share');
  }
});
