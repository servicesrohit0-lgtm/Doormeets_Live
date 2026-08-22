const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

/**
 * These validators talk to Mongoose models, so the models are stubbed via the require cache.
 * That keeps the tests fast and DB-free while still exercising the real branching logic —
 * which is what decides money and what regressed before.
 */
const stubs = {};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  for (const [suffix, impl] of Object.entries(stubs)) {
    if (request.endsWith(suffix)) return impl;
  }
  return originalLoad(request, parent, isMain);
};

const makeModelStub = () => ({
  doc: null,
  findOne: async function () { return this.doc; },
  findById: function () {
    const doc = this.doc;
    // Chainable: supports both `await Model.findById(x)` directly and the
    // `.select(...).lean()` chain promoValidator's category branch uses.
    const chain = { select: () => chain, lean: async () => doc, then: (resolve) => resolve(doc) };
    return chain;
  },
  // The validator issues two different counts against Booking. Distinguish them by filter so
  // each can be controlled independently:
  //   { userId, promoCodeId, promoApplied }        -> how many times this user used THIS code
  //   { userId, status: { $nin: [...] } }          -> how many real bookings this user has
  countDocuments: async function (filter = {}) {
    if (filter.promoCodeId) return this.promoUsageCount || 0;
    return this.priorBookingsCount || 0;
  },
  findOneAndUpdate: async function (filter) {
    this.lastFilter = filter;
    return this.reserveResult === undefined ? this.doc : this.reserveResult;
  },
  findByIdAndUpdate: async function () { return this.doc; },
  promoUsageCount: 0,
  priorBookingsCount: 0
});

const PromoCodeStub = makeModelStub();
const VoucherStub = makeModelStub();
const BookingStub = makeModelStub();
const ServiceStub = makeModelStub();

stubs['models/PromoCode'] = PromoCodeStub;
stubs['models/Voucher'] = VoucherStub;
stubs['models/Booking'] = BookingStub;
stubs['models/Service'] = ServiceStub;

const {
  validateAndCalculatePromo, resolvePromoAcrossGroups, PromoValidationError
} = require('../utils/promoValidator');
const {
  validateAndCalculateVoucher, reserveVoucherUsage, VoucherValidationError
} = require('../utils/voucherValidator');

const future = () => new Date(Date.now() + 7 * 24 * 3600 * 1000);
const past = () => new Date(Date.now() - 24 * 3600 * 1000);

const basePromo = (over = {}) => ({
  _id: 'promo1', code: 'SAVE10', discountType: 'percentage', discountValue: 10,
  maxDiscountAmount: null, minOrderValue: 0, maxDiscountQty: null, appliesTo: 'all',
  serviceId: null, categoryId: null, zoneIds: [], expiryDate: future(),
  usageLimit: null, usageCount: 0, perUserLimit: null, isActive: true, ...over
});

const baseVoucher = (over = {}) => ({
  _id: 'v1', code: 'GIFT50', type: 'all_discount', value: 50, discountType: 'flat',
  serviceId: null, categoryId: null, maxDiscountQty: null, minOrderValue: 0,
  expiryDate: future(), usageLimit: null, usageCount: 0, oneTimePerUser: true,
  redeemedBy: [], isActive: true, ...over
});

const rejects = async (fn, ErrType, re) => {
  await assert.rejects(fn, (err) => {
    assert.ok(err instanceof ErrType, `expected ${ErrType.name}, got ${err.name}: ${err.message}`);
    if (re) assert.match(err.message, re);
    return true;
  });
};

// ─────────────────────────── PROMO CODES ───────────────────────────

test('promo: percentage discount is computed from the server-side base price', async () => {
  PromoCodeStub.doc = basePromo();
  const { discountAmount } = await validateAndCalculatePromo({ code: 'SAVE10', basePrice: 1000 });
  assert.strictEqual(discountAmount, 100);
});

test('promo: maxDiscountAmount caps a percentage discount', async () => {
  PromoCodeStub.doc = basePromo({ discountValue: 50, maxDiscountAmount: 200 });
  const { discountAmount } = await validateAndCalculatePromo({ code: 'SAVE10', basePrice: 1000 });
  assert.strictEqual(discountAmount, 200);
});

test('promo: discount can never exceed the order value', async () => {
  PromoCodeStub.doc = basePromo({ discountType: 'flat', discountValue: 5000 });
  const { discountAmount } = await validateAndCalculatePromo({ code: 'SAVE10', basePrice: 300 });
  assert.strictEqual(discountAmount, 300);
});

test('promo: expired and limit-exhausted codes are rejected', async () => {
  PromoCodeStub.doc = basePromo({ expiryDate: past() });
  await rejects(() => validateAndCalculatePromo({ code: 'X', basePrice: 100 }), PromoValidationError, /expired/i);

  PromoCodeStub.doc = basePromo({ usageLimit: 5, usageCount: 5 });
  await rejects(() => validateAndCalculatePromo({ code: 'X', basePrice: 100 }), PromoValidationError, /limit/i);
});

test('promo: minOrderValue is enforced', async () => {
  PromoCodeStub.doc = basePromo({ minOrderValue: 500 });
  await rejects(() => validateAndCalculatePromo({ code: 'X', basePrice: 400 }), PromoValidationError, /Minimum order value/);
});

test('NEW: promo zoneIds are enforced (empty = global)', async () => {
  // Empty zoneIds stays global — unchanged behaviour for every existing promo.
  PromoCodeStub.doc = basePromo({ zoneIds: [] });
  const global = await validateAndCalculatePromo({ code: 'X', basePrice: 1000, zoneId: 'zoneB' });
  assert.strictEqual(global.discountAmount, 100);

  // Scoped promo: right zone passes, wrong zone and missing zone are rejected.
  PromoCodeStub.doc = basePromo({ zoneIds: ['zoneA'] });
  const inZone = await validateAndCalculatePromo({ code: 'X', basePrice: 1000, zoneId: 'zoneA' });
  assert.strictEqual(inZone.discountAmount, 100);

  await rejects(
    () => validateAndCalculatePromo({ code: 'X', basePrice: 1000, zoneId: 'zoneB' }),
    PromoValidationError, /not available in your area/i
  );
  await rejects(
    () => validateAndCalculatePromo({ code: 'X', basePrice: 1000 }),
    PromoValidationError, /not available in your area/i
  );
});

test('NEW: promo perUserLimit is enforced from the booking ledger', async () => {
  // null = unlimited per user, the historical behaviour.
  PromoCodeStub.doc = basePromo({ perUserLimit: null });
  BookingStub.promoUsageCount = 99;
  const unlimited = await validateAndCalculatePromo({ code: 'X', basePrice: 1000, userId: 'u1' });
  assert.strictEqual(unlimited.discountAmount, 100);

  // Under the cap passes.
  PromoCodeStub.doc = basePromo({ perUserLimit: 2 });
  BookingStub.promoUsageCount = 1;
  const under = await validateAndCalculatePromo({ code: 'X', basePrice: 1000, userId: 'u1' });
  assert.strictEqual(under.discountAmount, 100);

  // At the cap is rejected.
  BookingStub.promoUsageCount = 2;
  await rejects(
    () => validateAndCalculatePromo({ code: 'X', basePrice: 1000, userId: 'u1' }),
    PromoValidationError, /already used this promo code/i
  );

  // A capped promo requires a signed-in user.
  await rejects(
    () => validateAndCalculatePromo({ code: 'X', basePrice: 1000 }),
    PromoValidationError, /sign in/i
  );
  BookingStub.promoUsageCount = 0;
});

test('NEW: firstBookingOnly allows a customer with no prior bookings', async () => {
  PromoCodeStub.doc = basePromo({ firstBookingOnly: true });
  BookingStub.priorBookingsCount = 0;
  BookingStub.promoUsageCount = 0;
  const { discountAmount } = await validateAndCalculatePromo({
    code: 'WELCOME', basePrice: 1000, userId: 'newUser'
  });
  assert.strictEqual(discountAmount, 100);
});

test('NEW: firstBookingOnly rejects a customer who has already booked', async () => {
  PromoCodeStub.doc = basePromo({ firstBookingOnly: true });
  BookingStub.priorBookingsCount = 1;
  await rejects(
    () => validateAndCalculatePromo({ code: 'WELCOME', basePrice: 1000, userId: 'u1' }),
    PromoValidationError, /first booking only/i
  );
  BookingStub.priorBookingsCount = 0;
});

test('NEW: firstBookingOnly requires a signed-in user', async () => {
  PromoCodeStub.doc = basePromo({ firstBookingOnly: true });
  await rejects(
    () => validateAndCalculatePromo({ code: 'WELCOME', basePrice: 1000 }),
    PromoValidationError, /sign in/i
  );
});

test('NEW: firstBookingOnly does not change behaviour when off', async () => {
  PromoCodeStub.doc = basePromo({ firstBookingOnly: false });
  BookingStub.priorBookingsCount = 5; // plenty of prior bookings
  const { discountAmount } = await validateAndCalculatePromo({
    code: 'SAVE10', basePrice: 1000, userId: 'u1'
  });
  assert.strictEqual(discountAmount, 100, 'existing promos must be unaffected');
  BookingStub.priorBookingsCount = 0;
});

test('NEW: firstBookingOnly implies a cap of one redemption per user', async () => {
  // Closes the book -> cancel -> rebook loop: the cancellation makes priorBookings 0 again,
  // but the promo-usage ledger still remembers the redemption.
  PromoCodeStub.doc = basePromo({ firstBookingOnly: true });
  BookingStub.priorBookingsCount = 0;   // their only booking was cancelled
  BookingStub.promoUsageCount = 1;      // ...but they already redeemed this code on it
  await rejects(
    () => validateAndCalculatePromo({ code: 'WELCOME', basePrice: 1000, userId: 'u1' }),
    PromoValidationError, /already used this promo code/i
  );
  BookingStub.promoUsageCount = 0;
});

test('NEW: an explicit perUserLimit widens the implicit cap', async () => {
  PromoCodeStub.doc = basePromo({ firstBookingOnly: true, perUserLimit: 3 });
  BookingStub.priorBookingsCount = 0;
  BookingStub.promoUsageCount = 2;      // under the explicit cap of 3
  const { discountAmount } = await validateAndCalculatePromo({
    code: 'WELCOME', basePrice: 1000, userId: 'u1'
  });
  assert.strictEqual(discountAmount, 100);
  BookingStub.promoUsageCount = 0;
});

// ─────────────────── MULTI-CATEGORY CHECKOUT (resolvePromoAcrossGroups) ───────────────────

test('CRITICAL: a service-scoped promo discounts only ITS OWN category, not the combined cart', () => {
  // Reproduces the exact reported bug: Electrician ₹881 + Carpenter ₹178 in one multi-category
  // checkout, ELEC1000 (15% off) scoped to a specific Electrician service. Before this fix, the
  // preview computed 15% of the COMBINED ₹1059 (=₹158.85); the real per-category booking always
  // correctly computed 15% of Electrician's own ₹881 (=₹132.15). They must now agree.
  return (async () => {
    PromoCodeStub.doc = basePromo({
      code: 'ELEC1000', discountType: 'percentage', discountValue: 15,
      appliesTo: 'service', serviceId: 'svcElec'
    });

    const groups = [
      { label: 'Electrician', basePrice: 881, serviceIds: ['svcElec'], quantity: 1 },
      { label: 'Carpenter', basePrice: 178, serviceIds: ['svcCarp'], quantity: 1 }
    ];

    const result = await resolvePromoAcrossGroups({ code: 'ELEC1000', groups });

    assert.strictEqual(result.groupIndex, 0);
    assert.strictEqual(result.label, 'Electrician');
    assert.strictEqual(result.discountAmount, 132.15, 'must be 15% of ₹881, never 15% of the combined ₹1059');
  })();
});

test('resolvePromoAcrossGroups finds the matching category regardless of its position', () => {
  return (async () => {
    PromoCodeStub.doc = basePromo({
      code: 'CAR100', discountType: 'flat', discountValue: 20,
      appliesTo: 'service', serviceId: 'svcCarp'
    });

    const groups = [
      { label: 'Electrician', basePrice: 881, serviceIds: ['svcElec'], quantity: 1 },
      { label: 'Carpenter', basePrice: 178, serviceIds: ['svcCarp'], quantity: 1 }
    ];

    const result = await resolvePromoAcrossGroups({ code: 'CAR100', groups });
    assert.strictEqual(result.groupIndex, 1);
    assert.strictEqual(result.label, 'Carpenter');
    assert.strictEqual(result.discountAmount, 20);
  })();
});

test('resolvePromoAcrossGroups throws when no category matches, same message a single category would give', () => {
  return (async () => {
    PromoCodeStub.doc = basePromo({
      code: 'PLUMB50', appliesTo: 'service', serviceId: 'svcPlumber'
    });

    const groups = [
      { label: 'Electrician', basePrice: 881, serviceIds: ['svcElec'], quantity: 1 },
      { label: 'Carpenter', basePrice: 178, serviceIds: ['svcCarp'], quantity: 1 }
    ];

    await rejects(
      () => resolvePromoAcrossGroups({ code: 'PLUMB50', groups }),
      PromoValidationError,
      /not applicable to the selected service/i
    );
  })();
});

test('a category-scoped promo still applies to the one category it belongs to in a multi-category cart', () => {
  return (async () => {
    ServiceStub.doc = { categoryId: 'catElectrician' };
    PromoCodeStub.doc = basePromo({
      code: 'CATELEC', discountType: 'percentage', discountValue: 10,
      appliesTo: 'category', categoryId: 'catElectrician'
    });

    const groups = [
      { label: 'Electrician', basePrice: 881, serviceIds: ['svcElec'], quantity: 1 },
      { label: 'Carpenter', basePrice: 178, serviceIds: ['svcCarp'], quantity: 1 }
    ];

    const result = await resolvePromoAcrossGroups({ code: 'CATELEC', groups });
    assert.strictEqual(result.groupIndex, 0);
    assert.strictEqual(result.discountAmount, 88.1, 'must be 10% of Electrician\'s own ₹881');
    ServiceStub.doc = null;
  })();
});

// ─────────────────────────── GIFT VOUCHERS ───────────────────────────

test('voucher: flat discount is computed from the server-side base price', async () => {
  VoucherStub.doc = baseVoucher();
  const { discountAmount } = await validateAndCalculateVoucher({
    code: 'GIFT50', basePrice: 1000, userId: 'u1'
  });
  assert.strictEqual(discountAmount, 50);
});

test('voucher: discount can never exceed the order value', async () => {
  VoucherStub.doc = baseVoucher({ value: 5000 });
  const { discountAmount } = await validateAndCalculateVoucher({
    code: 'GIFT50', basePrice: 300, userId: 'u1'
  });
  assert.strictEqual(discountAmount, 300);
});

test('CRITICAL: expired / inactive / exhausted vouchers are rejected', async () => {
  // The old booking path re-found the voucher by code with NO checks at all, so these were
  // all honoured AND recorded.
  VoucherStub.doc = baseVoucher({ expiryDate: past() });
  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 1000, userId: 'u1' }),
    VoucherValidationError, /expired/i);

  VoucherStub.doc = baseVoucher({ usageLimit: 3, usageCount: 3 });
  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 1000, userId: 'u1' }),
    VoucherValidationError, /limit/i);

  // isActive:true is part of the findOne filter, so an inactive voucher simply isn't found.
  VoucherStub.doc = null;
  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 1000, userId: 'u1' }),
    VoucherValidationError, /Invalid or inactive/i);
});

test('CRITICAL: oneTimePerUser blocks a second redemption by the same user', async () => {
  VoucherStub.doc = baseVoucher({
    oneTimePerUser: true,
    redeemedBy: [{ userId: 'u1', redeemedAt: new Date() }]
  });

  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 1000, userId: 'u1' }),
    VoucherValidationError, /already claimed/i);

  // A different user is unaffected.
  const other = await validateAndCalculateVoucher({ code: 'X', basePrice: 1000, userId: 'u2' });
  assert.strictEqual(other.discountAmount, 50);

  // And the check requires knowing who is asking.
  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 1000 }),
    VoucherValidationError, /sign in/i);
});

test('voucher: minOrderValue and service scope are enforced', async () => {
  VoucherStub.doc = baseVoucher({ minOrderValue: 500 });
  await rejects(() => validateAndCalculateVoucher({ code: 'X', basePrice: 400, userId: 'u1' }),
    VoucherValidationError, /Minimum order value/);

  VoucherStub.doc = baseVoucher({ type: 'service_discount', serviceId: 'svcA' });
  await rejects(
    () => validateAndCalculateVoucher({ code: 'X', basePrice: 1000, serviceId: 'svcB', userId: 'u1' }),
    VoucherValidationError, /not applicable to the selected service/i
  );

  const ok = await validateAndCalculateVoucher({
    code: 'X', basePrice: 1000, serviceId: 'svcA', userId: 'u1'
  });
  assert.strictEqual(ok.discountAmount, 50);
});

test('voucher: a wallet gift card carries no checkout discount', async () => {
  VoucherStub.doc = baseVoucher({ type: 'wallet', value: 500, discountType: null });
  const { voucher, discountAmount } = await validateAndCalculateVoucher({
    code: 'X', basePrice: 1000, userId: 'u1'
  });
  assert.strictEqual(voucher.type, 'wallet');
  assert.strictEqual(discountAmount, 0, 'wallet cards are credited at /redeem, not discounted at checkout');
});

test('CRITICAL: reserveVoucherUsage guards the limit and the per-user rule atomically', async () => {
  VoucherStub.doc = baseVoucher();
  VoucherStub.reserveResult = VoucherStub.doc;

  await reserveVoucherUsage('v1', 'u1');
  const f = VoucherStub.lastFilter;

  // Both guards must live in the QUERY, not in JS above it — that is what makes two concurrent
  // requests unable to both succeed (the old code was a read-modify-write).
  assert.strictEqual(f._id, 'v1');
  assert.strictEqual(f.isActive, true);
  assert.ok(f.$or, 'global usage limit must be guarded in the filter');
  assert.ok(f.$and, 'per-user rule must be guarded in the filter');

  const perUser = JSON.stringify(f.$and);
  assert.match(perUser, /oneTimePerUser/);
  assert.match(perUser, /redeemedBy\.userId/);

  // A lost race returns null so the caller can refuse rather than double-credit.
  VoucherStub.reserveResult = null;
  assert.strictEqual(await reserveVoucherUsage('v1', 'u1'), null);
  VoucherStub.reserveResult = undefined;
});

test('both validators reject a missing code', async () => {
  await rejects(() => validateAndCalculatePromo({ basePrice: 100 }), PromoValidationError, /required/i);
  await rejects(() => validateAndCalculateVoucher({ basePrice: 100 }), VoucherValidationError, /required/i);
});
