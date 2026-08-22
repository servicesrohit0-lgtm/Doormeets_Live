const test = require('node:test');
const assert = require('node:assert');

const {
  normalizeServiceIds,
  matchesServiceScope,
  isUserAllowedForPromo
} = require('../utils/promoValidator');

test('normalizeServiceIds prefers the serviceIds array over a single serviceId', () => {
  const ids = normalizeServiceIds('legacyId', ['a', 'b', 'a']);
  assert.deepStrictEqual(ids, ['a', 'b'], 'deduped, and the array wins over the legacy single id');
});

test('normalizeServiceIds falls back to the single serviceId when no array is given', () => {
  assert.deepStrictEqual(normalizeServiceIds('legacyId', undefined), ['legacyId']);
  assert.deepStrictEqual(normalizeServiceIds('legacyId', []), ['legacyId']);
});

test('normalizeServiceIds returns empty for no ids at all', () => {
  assert.deepStrictEqual(normalizeServiceIds(undefined, undefined), []);
  assert.deepStrictEqual(normalizeServiceIds(null, []), []);
});

test('normalizeServiceIds stringifies non-string ids (e.g. Mongoose ObjectIds)', () => {
  const objId = { toString: () => 'abc123' };
  assert.deepStrictEqual(normalizeServiceIds(objId, undefined), ['abc123']);
});

test('CRITICAL: matchesServiceScope matches the 2nd+ service in the cart, not just the first', () => {
  // This is the reported bug: a promo scoped to "Switchboard Repair" was rejected when the
  // customer's cart had "Ceiling Fan Repair" as the first item and "Switchboard Repair" second.
  const cartServiceIds = ['ceilingFanRepairId', 'switchboardRepairId'];
  assert.strictEqual(matchesServiceScope(cartServiceIds, 'switchboardRepairId'), true);
  assert.strictEqual(matchesServiceScope(cartServiceIds, 'ceilingFanRepairId'), true);
});

test('matchesServiceScope rejects a service genuinely not in the cart', () => {
  assert.strictEqual(matchesServiceScope(['ceilingFanRepairId'], 'switchboardRepairId'), false);
});

test('matchesServiceScope rejects an empty cart rather than throwing', () => {
  assert.strictEqual(matchesServiceScope([], 'anyServiceId'), false);
});

test('matchesServiceScope compares against the stringified promo.serviceId (ObjectId-safe)', () => {
  const promoServiceId = { toString: () => 'switchboardRepairId' };
  assert.strictEqual(matchesServiceScope(['switchboardRepairId'], promoServiceId), true);
});

test("isUserAllowedForPromo: 'all' scope always passes, no userId required", () => {
  assert.strictEqual(isUserAllowedForPromo({ userScope: 'all' }, null), true);
  assert.strictEqual(isUserAllowedForPromo({ userScope: 'all' }, 'user1'), true);
});

test("isUserAllowedForPromo: 'specific' scope requires a signed-in user", () => {
  const promo = { userScope: 'specific', allowedUserIds: ['user1', 'user2'] };
  assert.strictEqual(isUserAllowedForPromo(promo, null), false);
});

test("isUserAllowedForPromo: 'specific' scope allows only the listed users", () => {
  const promo = { userScope: 'specific', allowedUserIds: ['user1', 'user2'] };
  assert.strictEqual(isUserAllowedForPromo(promo, 'user1'), true);
  assert.strictEqual(isUserAllowedForPromo(promo, 'user2'), true);
  assert.strictEqual(isUserAllowedForPromo(promo, 'user3'), false);
});

test('isUserAllowedForPromo compares ObjectIds by string, not reference', () => {
  const objId = { toString: () => 'user1' };
  const promo = { userScope: 'specific', allowedUserIds: [objId] };
  assert.strictEqual(isUserAllowedForPromo(promo, 'user1'), true);
});

test('isUserAllowedForPromo treats a missing allowedUserIds as nobody, not a crash', () => {
  assert.strictEqual(isUserAllowedForPromo({ userScope: 'specific' }, 'user1'), false);
});
