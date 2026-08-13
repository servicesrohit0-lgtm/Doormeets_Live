const test = require('node:test');
const assert = require('node:assert');

/**
 * Resolution rules for variant pricing, mirroring the block in
 * services/commissionService.js that picks a PricingConfig row for a booking.
 *
 * Kept as a standalone reference implementation so the ordering rules are pinned down and
 * documented: exact zone beats global, a variant row is never substituted for a base-service
 * row, and one zone's price never leaks into another.
 */
const resolveVariantPayout = (pricings, booking) => {
  const zoneId = booking.zoneId ? String(booking.zoneId) : null;
  const brandId = booking.brandId ? String(booking.brandId) : null;

  const matchesZone = p => zoneId && p.zoneId && String(p.zoneId) === zoneId;
  const isGlobalZone = p => !p.zoneId;
  const pickBy = (pred) => pricings.find(pred) || null;

  const lineVariants = (item) => {
    if (Array.isArray(item.selectedVariants) && item.selectedVariants.length) {
      return item.selectedVariants
        .filter(v => v && v.variantId)
        .map(v => ({ variantId: v.variantId, quantity: Number(v.quantity) || 1 }));
    }
    if (Array.isArray(item.variantIds) && item.variantIds.length) {
      return item.variantIds.filter(Boolean).map(variantId => ({ variantId, quantity: 1 }));
    }
    return item.variantId ? [{ variantId: item.variantId, quantity: 1 }] : [];
  };

  const rowForVariant = (variantId) => {
    const isThis = p => p.variantId && String(p.variantId) === String(variantId);
    return pickBy(p => isThis(p) && matchesZone(p)) || pickBy(p => isThis(p) && isGlobalZone(p));
  };

  let pricing = null;
  let basePayout = 0;
  let matched = 0;
  const unpriced = [];

  for (const item of booking.bookedItems || []) {
    const lineQty = Number(item.quantity) || 1;
    for (const { variantId, quantity } of lineVariants(item)) {
      const row = rowForVariant(variantId);
      if (!row) { unpriced.push(String(variantId)); continue; }
      matched += 1;
      if (!pricing) pricing = row;
      basePayout += (Number(row.vendorPayoutBase) || 0) * quantity * lineQty;
    }
  }

  if (matched === 0) {
    const isBase = p => !p.variantId;
    pricing =
      pickBy(p => isBase(p) && matchesZone(p)) ||
      pickBy(p => isBase(p) && brandId && p.brandId && String(p.brandId) === brandId) ||
      pickBy(p => isBase(p) && isGlobalZone(p) && !p.brandId) ||
      pickBy(isBase) ||
      null;
    basePayout = pricing ? (Number(pricing.vendorPayoutBase) || 0) : 0;
  }

  return { basePayout, pricing, unpriced, matched };
};

const row = (o) => ({ variantId: null, zoneId: null, brandId: null, vendorPayoutBase: 0, ...o });

// Two MULTI_VISIT variants, each with its own payout — the case from the admin screenshots.
const KITCHEN = 'variantKitchen';
const BATH_KITCHEN = 'variantBathKitchen';

const PRICINGS = [
  row({ variantId: KITCHEN, zoneId: 'zoneA', vendorPayoutBase: 1119 }),
  row({ variantId: BATH_KITCHEN, zoneId: 'zoneA', vendorPayoutBase: 1239 }),
  row({ variantId: KITCHEN, zoneId: 'zoneB', vendorPayoutBase: 900 }),
  row({ vendorPayoutBase: 500 }) // base-service, global
];

test('THE BUG: each variant is paid on its OWN row, not an arbitrary one', () => {
  const kitchen = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(kitchen.basePayout, 1119);

  const bathKitchen = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: BATH_KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(bathKitchen.basePayout, 1239);

  assert.notStrictEqual(kitchen.basePayout, bathKitchen.basePayout,
    'the two variants must not resolve to the same payout');
});

test('zone-specific rows win, and never leak across zones', () => {
  const inA = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA', bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  const inB = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneB', bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(inA.basePayout, 1119);
  assert.strictEqual(inB.basePayout, 900);
});

test('a zone with no row for that variant falls back to the global variant row, not another zone', () => {
  const withGlobal = [...PRICINGS, row({ variantId: KITCHEN, vendorPayoutBase: 800 })];
  const inC = resolveVariantPayout(withGlobal, {
    zoneId: 'zoneC', bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(inC.basePayout, 800, 'must use the global row, never zoneA/zoneB pricing');
});

test('several variants on one line are summed', () => {
  const both = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }, { variantId: BATH_KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(both.basePayout, 1119 + 1239);
});

test('quantity multiplies each variant', () => {
  const qty3 = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 3 }]
  });
  assert.strictEqual(qty3.basePayout, 1119 * 3);
});

test('an unpriced variant is reported and contributes 0, without breaking the rest', () => {
  const res = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }, { variantId: 'variantNeverPriced', quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(res.basePayout, 1119);
  assert.deepStrictEqual(res.unpriced, ['variantNeverPriced']);
});

test('a booking with no variants uses the base-service row', () => {
  const res = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ quantity: 1 }]
  });
  assert.strictEqual(res.basePayout, 500);
  assert.strictEqual(res.pricing.variantId, null, 'must not borrow a variant row');
});

test('a legacy single variantId still resolves', () => {
  const res = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ variantId: BATH_KITCHEN, quantity: 1 }]
  });
  assert.strictEqual(res.basePayout, 1239);
});

test('no pricing rows at all yields 0 and no row, so the percentage fallback takes over', () => {
  const res = resolveVariantPayout([], {
    zoneId: 'zoneA', bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 1 }], quantity: 1 }]
  });
  assert.strictEqual(res.basePayout, 0);
  assert.strictEqual(res.pricing, null);
});

test('per-variant quantity multiplies independently of line quantity', () => {
  // 2 lines, each containing 3x "Kitchen Only" -> 1119 x 3 x 2
  const res = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ selectedVariants: [{ variantId: KITCHEN, quantity: 3 }], quantity: 2 }]
  });
  assert.strictEqual(res.basePayout, 1119 * 3 * 2);
});

test('the earlier variantIds[] shape still resolves', () => {
  const res = resolveVariantPayout(PRICINGS, {
    zoneId: 'zoneA',
    bookedItems: [{ variantIds: [BATH_KITCHEN], quantity: 1 }]
  });
  assert.strictEqual(res.basePayout, 1239);
});
