const test = require('node:test');
const assert = require('node:assert');

/**
 * Customer-facing variant price resolution (catalogController service-detail endpoint).
 *
 * Regression under test: removing the legacy extraPrice fallback made the resolver
 *   (a) skip the lookup entirely when the zone was unresolved, hiding EVERY variant, and
 *   (b) match only zone-specific rows, hiding every globally-priced variant.
 * Production logs filled with "N variant(s) hidden — no Pricing Matrix row for zone unresolved".
 *
 * Mirrors the shipped priceForVariant precedence: this zone → Global (zoneId null) → not offered.
 */
const resolveVariants = (variants, pricings, targetZoneId) => {
  const priceForVariant = (variantId) => {
    const isThisVariant = p => p.variantId && p.variantId.toString() === variantId.toString();
    const zoneRow = targetZoneId
      ? pricings.find(p => isThisVariant(p) && p.zoneId && p.zoneId.toString() === targetZoneId.toString())
      : null;
    const row = zoneRow || pricings.find(p => isThisVariant(p) && !p.zoneId);
    if (!row) return null;
    return row.customerPrice ?? row.finalCustomerPrice ?? row.basePrice ?? null;
  };

  return variants
    .map(v => {
      const price = priceForVariant(v._id);
      return { ...v, extraPrice: Number(price || 0), isPriced: price !== null && price !== undefined };
    })
    .filter(v => v.isPriced);
};

const ZONE_INDORE = 'zoneIndore';
const ZONE_DEWAS = 'zoneDewas';
const VARIANTS = [{ _id: 'vA', title: 'Kitchen Only' }, { _id: 'vB', title: '1 Bathroom & Kitchen' }];

test('THE REGRESSION: a Global row prices the variant when no zone is resolved', () => {
  const pricings = [
    { variantId: 'vA', zoneId: null, customerPrice: 1399 },
    { variantId: 'vB', zoneId: null, customerPrice: 1549 }
  ];
  const out = resolveVariants(VARIANTS, pricings, null);
  assert.strictEqual(out.length, 2, 'no variant may be hidden just because the zone is unknown');
  assert.strictEqual(out[0].extraPrice, 1399);
  assert.strictEqual(out[1].extraPrice, 1549);
});

test('THE REGRESSION: a Global row prices the variant even when a zone IS resolved', () => {
  const pricings = [{ variantId: 'vA', zoneId: null, customerPrice: 1399 }];
  const out = resolveVariants([VARIANTS[0]], pricings, ZONE_INDORE);
  assert.strictEqual(out.length, 1, 'a globally-priced variant must not be hidden');
  assert.strictEqual(out[0].extraPrice, 1399);
});

test('a zone-specific row beats the Global row', () => {
  const pricings = [
    { variantId: 'vA', zoneId: null, customerPrice: 1399 },
    { variantId: 'vA', zoneId: ZONE_INDORE, customerPrice: 1250 }
  ];
  assert.strictEqual(resolveVariants([VARIANTS[0]], pricings, ZONE_INDORE)[0].extraPrice, 1250);
  // A zone with no specific row falls back to Global, never to another zone's price.
  assert.strictEqual(resolveVariants([VARIANTS[0]], pricings, ZONE_DEWAS)[0].extraPrice, 1399);
});

test("one zone's price never leaks into another", () => {
  const pricings = [{ variantId: 'vA', zoneId: ZONE_INDORE, customerPrice: 1250 }];
  // No Global row and no Dewas row -> genuinely not offered in Dewas.
  assert.deepStrictEqual(resolveVariants([VARIANTS[0]], pricings, ZONE_DEWAS), []);
});

test('a variant with no row at all is still not offered', () => {
  assert.deepStrictEqual(resolveVariants(VARIANTS, [], ZONE_INDORE), []);
  assert.deepStrictEqual(resolveVariants(VARIANTS, [], null), []);
});

test('only the unpriced variant is hidden, the priced one survives', () => {
  const pricings = [{ variantId: 'vA', zoneId: null, customerPrice: 1399 }];
  const out = resolveVariants(VARIANTS, pricings, ZONE_INDORE);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0]._id, 'vA');
});

test('customerPrice wins over the legacy finalCustomerPrice/basePrice fields', () => {
  const pricings = [{ variantId: 'vA', zoneId: null, customerPrice: 900, finalCustomerPrice: 800, basePrice: 700 }];
  assert.strictEqual(resolveVariants([VARIANTS[0]], pricings, null)[0].extraPrice, 900);

  const legacyOnly = [{ variantId: 'vA', zoneId: null, finalCustomerPrice: 800, basePrice: 700 }];
  assert.strictEqual(resolveVariants([VARIANTS[0]], legacyOnly, null)[0].extraPrice, 800);
});
