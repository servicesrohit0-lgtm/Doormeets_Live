const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

/**
 * vendorMatchService builds a Mongo query; these tests capture that query and evaluate it
 * against in-memory vendor documents. That verifies the actual shipped query shape (including
 * the $and/$or composition, which is where the bugs were) without needing a database.
 */
let capturedQuery = null;
let vendorPool = [];

const matchesValue = (fieldValue, condition) => {
  if (condition && condition.$in) {
    const arr = Array.isArray(fieldValue) ? fieldValue : [fieldValue];
    return condition.$in.some(want =>
      arr.some(have =>
        want instanceof RegExp ? want.test(String(have)) : String(want) === String(have)
      )
    );
  }
  if (condition && condition.$size !== undefined) {
    return Array.isArray(fieldValue) && fieldValue.length === condition.$size;
  }
  if (condition && condition.$exists !== undefined) {
    const present = fieldValue !== undefined && fieldValue !== null;
    return condition.$exists ? present : !present;
  }
  const arr = Array.isArray(fieldValue) ? fieldValue : [fieldValue];
  return arr.some(have => String(have) === String(condition));
};

const matchesQuery = (vendor, query) => Object.entries(query).every(([key, cond]) => {
  if (key === '$and') return cond.every(sub => matchesQuery(vendor, sub));
  if (key === '$or') return cond.some(sub => matchesQuery(vendor, sub));
  return matchesValue(vendor[key], cond);
});

const VendorStub = {
  find: (query) => {
    capturedQuery = query;
    const matched = vendorPool.filter(v => matchesQuery(v, query));
    return { select: () => ({ lean: async () => matched.map(v => ({ _id: v._id })) }) };
  },
  // Used by describeZoneFunnel, which runs the same conditions cumulatively to report where
  // vendors were eliminated. Deliberately does NOT touch capturedQuery — the tests that assert
  // on query shape are asserting about the real find(), not the diagnostic.
  countDocuments: async (query) => vendorPool.filter(v => matchesQuery(v, query)).length
};
const CategoryStub = { find: () => ({ select: async () => [] }) };
const SubCategoryStub = {
  findById: (id) => ({ select: () => ({ lean: async () => ({ title: `SubCat-${id}` }) }) })
};
const BrandStub = {
  find: () => ({ select: () => ({ lean: async () => [{ _id: 'brand1', title: 'Havells' }] }) })
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('models/Vendor')) return VendorStub;
  if (request.endsWith('models/Category')) return CategoryStub;
  if (request.endsWith('models/SubCategory')) return SubCategoryStub;
  if (request.endsWith('models/Brand')) return BrandStub;
  return originalLoad(request, parent, isMain);
};

const { findQualifiedVendorIds } = require('../services/vendorMatchService');

const ZONE_A = 'zoneA';
const ZONE_B = 'zoneB';
const ELECTRICIAN = 'catElectrician';
const PLUMBER = 'catPlumber';

const vendor = (o) => ({
  _id: o._id, isActive: true, service: [], categories: [],
  subCategories: [], brands: [], zoneId: null, zoneIds: [], ...o
});

const findFor = async ({ zone = ZONE_A, categoryId = ELECTRICIAN, subCategoryId = null, brandName = null }) =>
  findQualifiedVendorIds({
    service: subCategoryId ? { subCategoryId } : {},
    category: { _id: categoryId, title: 'Electrician' },
    categoryTitle: 'Electrician',
    zone: { _id: zone },
    brandName
  });

test('THE ASK: a vendor assigned to two zones receives bookings from BOTH', async () => {
  vendorPool = [
    vendor({ _id: 'multiZone', service: [ELECTRICIAN], zoneIds: [ZONE_A, ZONE_B] }),
    vendor({ _id: 'onlyA', service: [ELECTRICIAN], zoneIds: [ZONE_A] })
  ];

  const inA = await findFor({ zone: ZONE_A });
  assert.deepStrictEqual(inA.sort(), ['multiZone', 'onlyA'].sort());

  const inB = await findFor({ zone: ZONE_B });
  assert.deepStrictEqual(inB, ['multiZone'], 'the two-zone vendor must also match zone B');
});

test('a vendor outside the booking zone never matches', async () => {
  vendorPool = [vendor({ _id: 'onlyB', service: [ELECTRICIAN], zoneIds: [ZONE_B] })];
  assert.deepStrictEqual(await findFor({ zone: ZONE_A }), []);
});

test('the legacy single zoneId field still matches', async () => {
  vendorPool = [vendor({ _id: 'legacy', service: [ELECTRICIAN], zoneId: ZONE_A, zoneIds: [] })];
  assert.deepStrictEqual(await findFor({ zone: ZONE_A }), ['legacy']);
});

test('THE ASK: category assignment decides which bookings a vendor receives', async () => {
  vendorPool = [
    vendor({ _id: 'sparky', service: [ELECTRICIAN], zoneIds: [ZONE_A] }),
    vendor({ _id: 'plumber', service: [PLUMBER], zoneIds: [ZONE_A] })
  ];
  assert.deepStrictEqual(await findFor({ categoryId: ELECTRICIAN }), ['sparky']);
  assert.deepStrictEqual(await findFor({ categoryId: PLUMBER }), ['plumber']);
});

test('category matches whether stored on `service` or `categories`, by id or title', async () => {
  vendorPool = [
    vendor({ _id: 'byServiceId', service: [ELECTRICIAN], zoneIds: [ZONE_A] }),
    vendor({ _id: 'byCategoriesId', categories: [ELECTRICIAN], zoneIds: [ZONE_A] }),
    vendor({ _id: 'byTitle', service: ['Electrician'], zoneIds: [ZONE_A] }),
    vendor({ _id: 'byTitleCasing', service: ['electrician'], zoneIds: [ZONE_A] })
  ];
  const ids = await findFor({});
  assert.deepStrictEqual(ids.sort(), ['byCategoriesId', 'byServiceId', 'byTitle', 'byTitleCasing'].sort());
});

test('BUG A: a vendor with the category but NO sub-categories still receives bookings', async () => {
  // This was the live bug: sub-categories were a hard `$in` requirement, so a vendor who was
  // assigned a category but never ticked any sub-category matched nothing at all.
  vendorPool = [
    vendor({ _id: 'noSubs', service: [ELECTRICIAN], subCategories: [], zoneIds: [ZONE_A] }),
    vendor({ _id: 'withSub', service: [ELECTRICIAN], subCategories: ['sub1'], zoneIds: [ZONE_A] }),
    vendor({ _id: 'otherSub', service: [ELECTRICIAN], subCategories: ['sub9'], zoneIds: [ZONE_A] })
  ];

  const ids = await findFor({ subCategoryId: 'sub1' });
  assert.ok(ids.includes('noSubs'), 'unrestricted vendor must be eligible');
  assert.ok(ids.includes('withSub'), 'explicitly matching vendor must be eligible');
  assert.ok(!ids.includes('otherSub'), 'a vendor restricted to a DIFFERENT sub-category must not match');
});

test('BUG A: the same rule applies to brands', async () => {
  vendorPool = [
    vendor({ _id: 'noBrands', service: [ELECTRICIAN], brands: [], zoneIds: [ZONE_A] }),
    vendor({ _id: 'havells', service: [ELECTRICIAN], brands: ['Havells'], zoneIds: [ZONE_A] }),
    vendor({ _id: 'other', service: [ELECTRICIAN], brands: ['SomeoneElse'], zoneIds: [ZONE_A] })
  ];

  const ids = await findFor({ brandName: 'Havells' });
  assert.ok(ids.includes('noBrands'));
  assert.ok(ids.includes('havells'));
  assert.ok(!ids.includes('other'));
});

test('zone and category are both required — neither alone is enough', async () => {
  vendorPool = [
    vendor({ _id: 'rightCatWrongZone', service: [ELECTRICIAN], zoneIds: [ZONE_B] }),
    vendor({ _id: 'wrongCatRightZone', service: [PLUMBER], zoneIds: [ZONE_A] }),
    vendor({ _id: 'both', service: [ELECTRICIAN], zoneIds: [ZONE_A] })
  ];
  assert.deepStrictEqual(await findFor({}), ['both']);
});

test('the query composes restrictions under $and so none can overwrite another', async () => {
  vendorPool = [vendor({ _id: 'v', service: [ELECTRICIAN], zoneIds: [ZONE_A] })];
  await findFor({ subCategoryId: 'sub1', brandName: 'Havells' });

  assert.ok(Array.isArray(capturedQuery.$and), 'restrictions must live in $and');
  // category, zone, sub-category, brand
  assert.strictEqual(capturedQuery.$and.length, 4);
  assert.strictEqual(capturedQuery.isActive, true);
});

test('no zone means no candidates (never a platform-wide broadcast)', async () => {
  vendorPool = [vendor({ _id: 'v', service: [ELECTRICIAN], zoneIds: [ZONE_A] })];
  const ids = await findQualifiedVendorIds({
    service: {}, category: { _id: ELECTRICIAN, title: 'Electrician' },
    categoryTitle: 'Electrician', zone: null
  });
  assert.deepStrictEqual(ids, []);
});

// ── Zone authorisation: admin assignment vs the vendor's own address ────────────────────
// zoneIds[] is the admin's assignment. zoneId is legacy AND is overwritten by the vendor's
// own address screen from their GPS location. Matching on zoneId unconditionally let a vendor
// whose address sat in a zone keep receiving that zone's bookings after an admin removed it.

test('THE BUG: a stale zoneId does not grant a zone the admin removed', async () => {
  vendorPool = [
    // Admin assigned Indore only, but the vendor's address put zoneId = Dewas.
    vendor({ _id: 'movedVendor', service: [ELECTRICIAN], zoneIds: [ZONE_A], zoneId: ZONE_B })
  ];

  const inA = await findFor({ zone: ZONE_A });
  assert.deepStrictEqual(inA, ['movedVendor'], 'the assigned zone must still match');

  const inB = await findFor({ zone: ZONE_B });
  assert.deepStrictEqual(inB, [], 'the removed zone must NOT match via the stale zoneId');
});

test('a legacy vendor with only zoneId still receives bookings', async () => {
  // No admin assignment at all -> fall back to zoneId so older records keep working.
  vendorPool = [vendor({ _id: 'legacy', service: [ELECTRICIAN], zoneIds: [], zoneId: ZONE_A })];
  assert.deepStrictEqual(await findFor({ zone: ZONE_A }), ['legacy']);
  assert.deepStrictEqual(await findFor({ zone: ZONE_B }), []);
});

test('an admin assignment overrides the legacy field in both directions', async () => {
  vendorPool = [
    vendor({ _id: 'v', service: [ELECTRICIAN], zoneIds: [ZONE_A, ZONE_B], zoneId: ZONE_A })
  ];
  // Both assigned zones match, regardless of which one zoneId happens to hold.
  assert.deepStrictEqual((await findFor({ zone: ZONE_A })), ['v']);
  assert.deepStrictEqual((await findFor({ zone: ZONE_B })), ['v']);
});

// ── Zone funnel diagnostics ─────────────────────────────────────────────────────────────
//
// When a booking finds nobody, the log has to say WHICH gate emptied the list. The funnel
// re-runs the same conditions cumulatively, so the first count that drops is the reason.
// It also answers the question the booking path needs: was anyone online and ready BEFORE
// the slot check ran? "Nobody is online" and "everybody is booked" are different failures
// and must not both surface as SLOT_UNAVAILABLE.

const { describeZoneFunnel } = require('../services/vendorMatchService');

const ready = (o) => vendor({
  approvalStatus: 'approved', isOnline: true, availability: 'AVAILABLE', ...o
});

const funnelFor = (overrides = {}) => describeZoneFunnel({
  service: {}, category: { _id: ELECTRICIAN, title: 'Electrician' },
  categoryTitle: 'Electrician', zone: { _id: ZONE_A, name: 'Indore' }, ...overrides
});

const countAt = (funnel, label) => funnel.stages.find(s => s.label === label).count;

test('the funnel reports zone first, and names the zone as the cause when it is empty', async () => {
  vendorPool = [ready({ _id: 'elsewhere', service: [ELECTRICIAN], zoneIds: [ZONE_B] })];

  const funnel = await funnelFor();
  assert.strictEqual(funnel.stages[0].label, 'zone', 'zone must be the first gate reported');
  assert.strictEqual(countAt(funnel, 'zone'), 0, 'nobody is assigned to this zone');
  assert.strictEqual(funnel.eligible, 0);
});

test('the funnel pinpoints the category when the zone itself is populated', async () => {
  vendorPool = [ready({ _id: 'plumber', service: [PLUMBER], zoneIds: [ZONE_A] })];

  const funnel = await funnelFor();
  assert.strictEqual(countAt(funnel, 'zone'), 1, 'the vendor IS in the zone');
  assert.strictEqual(countAt(funnel, 'category'), 0, 'but does not serve this category');
});

test('THE FIX: offline is reported separately from booked', async () => {
  // Three vendors serve this category in this zone. None is online. That is NOT a slot
  // problem — no alternative time can help — so the booking must go to admin, not return
  // SLOT_UNAVAILABLE. `dispatchable` is what the booking path branches on.
  vendorPool = [
    ready({ _id: 'a', service: [ELECTRICIAN], zoneIds: [ZONE_A], isOnline: false }),
    ready({ _id: 'b', service: [ELECTRICIAN], zoneIds: [ZONE_A], isOnline: false }),
    ready({ _id: 'c', service: [ELECTRICIAN], zoneIds: [ZONE_A], isOnline: false })
  ];

  const funnel = await funnelFor();
  assert.strictEqual(funnel.eligible, 3, 'all three are eligible for the zone + category');
  assert.strictEqual(funnel.online, 0);
  assert.strictEqual(funnel.dispatchable, 0, 'nobody dispatchable -> route to admin, not SLOT_UNAVAILABLE');
});

test('THE FIX: online-and-ready vendors make it a genuine slot problem', async () => {
  vendorPool = [
    ready({ _id: 'a', service: [ELECTRICIAN], zoneIds: [ZONE_A] }),
    ready({ _id: 'b', service: [ELECTRICIAN], zoneIds: [ZONE_A], isOnline: false })
  ];

  const funnel = await funnelFor();
  assert.strictEqual(funnel.eligible, 2);
  assert.strictEqual(funnel.online, 1);
  assert.strictEqual(funnel.dispatchable, 1,
    'someone was available; only the slot check can have removed them -> SLOT_UNAVAILABLE is correct');
});

test('an unapproved vendor is eligible but never dispatchable', async () => {
  vendorPool = [ready({ _id: 'pending', service: [ELECTRICIAN], zoneIds: [ZONE_A], approvalStatus: 'pending' })];

  const funnel = await funnelFor();
  assert.strictEqual(funnel.eligible, 1);
  assert.strictEqual(countAt(funnel, 'approved'), 0);
  assert.strictEqual(funnel.dispatchable, 0);
});

test('the funnel eligible count agrees with what findQualifiedVendorIds returns', async () => {
  vendorPool = [
    ready({ _id: 'a', service: [ELECTRICIAN], zoneIds: [ZONE_A] }),
    ready({ _id: 'b', service: [ELECTRICIAN], zoneIds: [ZONE_A], isOnline: false }),
    ready({ _id: 'c', service: [PLUMBER], zoneIds: [ZONE_A] }),
    ready({ _id: 'd', service: [ELECTRICIAN], zoneIds: [ZONE_B] })
  ];

  const ids = await findFor({});
  const funnel = await funnelFor();
  assert.strictEqual(funnel.eligible, ids.length,
    'the diagnostic must describe the same query that selected the vendors');
});

test('no zone means no funnel — never a platform-wide count', async () => {
  vendorPool = [ready({ _id: 'a', service: [ELECTRICIAN], zoneIds: [ZONE_A] })];
  assert.strictEqual(await describeZoneFunnel({ zone: null }), null);
  assert.strictEqual(await describeZoneFunnel(null), null);
});
