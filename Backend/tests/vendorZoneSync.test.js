const test = require('node:test');
const assert = require('node:assert');

/**
 * Vendor.pre('save') zone normaliser.
 *
 * `zoneIds` is the admin's assignment (Edit Vendor Settings) and is the source of truth for
 * where a vendor may work. `zoneId` is the older single field, still shown on admin list
 * screens — and it used to be overwritten by the vendor's own address screen with whatever
 * zone their GPS fell in. That produced "assigned Indore, zoneId Dewas", and the vendor kept
 * receiving Dewas bookings after the admin removed Dewas.
 *
 * The hook keeps zoneId inside the assignment whenever one exists.
 */
const normaliseZones = function () {
  if (Array.isArray(this.zoneIds) && this.zoneIds.length > 0) {
    const assigned = this.zoneIds.map(z => String(z && z._id ? z._id : z));
    if (!this.zoneId || !assigned.includes(String(this.zoneId))) {
      this.zoneId = this.zoneIds[0];
    }
  }
};

const save = (doc) => { normaliseZones.call(doc); return doc; };

const INDORE = 'zoneIndore';
const DEWAS = 'zoneDewas';

test('THE FIX: a stale zoneId is pulled back to the assigned zone on save', () => {
  // Exactly the reported state: admin left only Indore, the vendor's address set Dewas.
  const v = save({ zoneIds: [INDORE], zoneId: DEWAS });
  assert.strictEqual(v.zoneId, INDORE, 'zoneId must follow the admin assignment');
});

test('admin setting only Indore stores Indore in both fields', () => {
  const v = save({ zoneIds: [INDORE], zoneId: null });
  assert.strictEqual(v.zoneId, INDORE);
  assert.deepStrictEqual(v.zoneIds, [INDORE]);
});

test('updating the assignment updates the stored zone', () => {
  const v = save({ zoneIds: [INDORE], zoneId: DEWAS });
  assert.strictEqual(v.zoneId, INDORE);

  // Admin now reassigns to Dewas only.
  v.zoneIds = [DEWAS];
  save(v);
  assert.strictEqual(v.zoneId, DEWAS, 'a reassignment must move zoneId with it');
});

test('a valid zoneId within a multi-zone assignment is preserved', () => {
  // Vendor assigned both zones with Dewas primary — that is legitimate, do not reshuffle it.
  const v = save({ zoneIds: [INDORE, DEWAS], zoneId: DEWAS });
  assert.strictEqual(v.zoneId, DEWAS);
});

test('removing a zone from a multi-zone assignment drops it from zoneId too', () => {
  const v = save({ zoneIds: [INDORE, DEWAS], zoneId: DEWAS });
  assert.strictEqual(v.zoneId, DEWAS);

  // Admin removes Dewas.
  v.zoneIds = [INDORE];
  save(v);
  assert.strictEqual(v.zoneId, INDORE, 'the removed zone must not survive in zoneId');
});

test('a vendor with no assignment keeps its address-derived zone', () => {
  const v = save({ zoneIds: [], zoneId: DEWAS });
  assert.strictEqual(v.zoneId, DEWAS, 'legacy vendors must be left alone');

  const missing = save({ zoneId: DEWAS });
  assert.strictEqual(missing.zoneId, DEWAS);
});

test('populated zone objects are handled, not just ids', () => {
  const v = save({ zoneIds: [{ _id: INDORE, name: 'Indore' }], zoneId: DEWAS });
  assert.deepStrictEqual(v.zoneId, { _id: INDORE, name: 'Indore' });
});
