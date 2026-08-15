const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Integration cover for the admin coverage heatmap.
 *
 * The feature rests on one claim: coverage means ZONE ASSIGNMENT, because that is what
 * vendorMatchService actually dispatches on. A vendor serves every zone in their `zoneIds`
 * assignment regardless of how far away they live, and serves nothing outside it however close
 * they are. Getting that backwards (measuring a radius around each vendor) would tell an admin to
 * hire in the wrong place, so these tests pin the zone rules — including the two that have
 * already caused live incidents in this codebase: assignment beating the legacy address-derived
 * `zoneId`, and nested zones being unioned rather than double-counted.
 *
 * Geography: two 0.1 deg squares near Indore, ~24 km apart, plus a large square containing both.
 */

const { getHeatmapOverview } = require('../controllers/adminControllers/adminHeatmapController');
const Vendor = require('../models/Vendor');
const Booking = require('../models/Booking');
const Zone = require('../models/Zone');
const { BOOKING_STATUS, VENDOR_STATUS } = require('../utils/constants');

const square = (lng, lat, size) => {
  const h = size / 2;
  return [[
    [lng - h, lat - h], [lng + h, lat - h], [lng + h, lat + h], [lng - h, lat + h], [lng - h, lat - h]
  ]];
};

const NORTH = { lat: 22.7196, lng: 75.8577 };
const SOUTH = { lat: 22.5196, lng: 75.8577 };

let mongod;
let northZone;
let southZone;

const makeBooking = (point, overrides = {}) => ({
  bookingNumber: `BK-${Math.random().toString(36).slice(2, 10)}`,
  userId: new mongoose.Types.ObjectId(),
  serviceId: new mongoose.Types.ObjectId(),
  serviceName: 'AC Service',
  serviceCategory: 'Electrician',
  address: {
    addressLine1: '1 Test Street',
    city: 'Indore',
    state: 'MP',
    pincode: '452001',
    lat: point.lat,
    lng: point.lng
  },
  scheduledDate: new Date(),
  scheduledTime: '10:00',
  timeSlot: { start: '10:00', end: '11:00' },
  status: BOOKING_STATUS.COMPLETED,
  basePrice: 1000,
  finalAmount: 1000,
  ...overrides
});

const makeVendor = (overrides = {}) => ({
  name: 'Test Vendor',
  phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
  approvalStatus: VENDOR_STATUS.APPROVED,
  isActive: true,
  categories: ['Electrician'],
  service: ['Electrician'],
  ...overrides
});

// Minimal stand-in for an Express response that captures what the controller sent.
const captureResponse = () => {
  const out = {};
  out.status = (code) => {
    out.statusCode = code;
    return out;
  };
  out.json = (body) => {
    out.body = body;
    return out;
  };
  return out;
};

const runOverview = async (query = {}) => {
  const res = captureResponse();
  // role SUPER_ADMIN => adminFilterHelper applies no scoping, so the test sees all seeded data.
  await getHeatmapOverview({ query, user: { role: 'SUPER_ADMIN' } }, res);
  assert.strictEqual(res.statusCode, 200, `expected 200, got ${res.statusCode}: ${JSON.stringify(res.body)}`);
  assert.strictEqual(res.body.success, true);
  return res.body.data;
};

const zoneRow = (data, zone) => data.zones.find((z) => String(z._id) === String(zone._id));

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'heatmap-test' });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test.beforeEach(async () => {
  await Promise.all([Vendor.deleteMany({}), Booking.deleteMany({}), Zone.deleteMany({})]);
  northZone = await Zone.create({
    name: 'North Indore',
    coordinates: { type: 'Polygon', coordinates: square(NORTH.lng, NORTH.lat, 0.1) }
  });
  southZone = await Zone.create({
    name: 'South Indore',
    coordinates: { type: 'Polygon', coordinates: square(SOUTH.lng, SOUTH.lat, 0.1) }
  });
});

test('supply follows the zone assignment, not the vendor distance', async () => {
  // One vendor, physically sitting in the north, but ASSIGNED to the south zone. Dispatch would
  // only ever offer them south jobs, so the heatmap must show the south covered and north bare —
  // the exact opposite of what a radius model would report.
  await Vendor.create(makeVendor({
    name: 'Assigned South',
    address: { city: 'Indore', lat: NORTH.lat, lng: NORTH.lng },
    zoneIds: [southZone._id]
  }));

  await Booking.create([
    makeBooking(NORTH, { zoneId: northZone._id }),
    makeBooking(SOUTH, { zoneId: southZone._id })
  ]);

  const data = await runOverview({ days: '30', cellKm: '2' });

  assert.strictEqual(zoneRow(data, northZone).vendors, 0, 'nobody is assigned to north');
  assert.strictEqual(zoneRow(data, southZone).vendors, 1, 'the vendor serves south despite living north');

  const northCell = data.cells.find((c) => Math.abs(c.lat - NORTH.lat) < 0.01);
  const southCell = data.cells.find((c) => Math.abs(c.lat - SOUTH.lat) < 0.01);
  assert.strictEqual(northCell.zoneVendors, 0);
  assert.strictEqual(northCell.severity, 'critical');
  assert.strictEqual(southCell.zoneVendors, 1);
  assert.strictEqual(data.summary.bookingsInsideCoveragePct, 50);
});

test('an admin assignment overrides the legacy address-derived zoneId', async () => {
  // zoneId is overwritten by the vendor's own address screen from their GPS. Once an admin has
  // set zoneIds, that assignment wins outright — mirroring vendorMatchService.zoneMatchCondition.
  // Reading zoneId here would resurrect a zone the admin had deliberately removed.
  await Vendor.create(makeVendor({
    name: 'Reassigned',
    zoneId: northZone._id,
    zoneIds: [southZone._id]
  }));

  const data = await runOverview({ days: '30' });

  assert.strictEqual(zoneRow(data, northZone).vendors, 0, 'the removed zone must not come back through zoneId');
  assert.strictEqual(zoneRow(data, southZone).vendors, 1);
});

test('a legacy vendor with no assignment still serves their zoneId', async () => {
  await Vendor.create(makeVendor({ name: 'Legacy', zoneId: northZone._id, zoneIds: [] }));

  const data = await runOverview({ days: '30' });

  assert.strictEqual(zoneRow(data, northZone).vendors, 1, 'unassigned vendors fall back to zoneId');
  assert.strictEqual(zoneRow(data, southZone).vendors, 0);
});

test('a vendor with no coordinates still counts as supply for their zone', async () => {
  // Only the map pin needs a location. Dropping such a vendor from supply — as a radius model
  // must — would understate the zone's real staffing.
  await Vendor.create(makeVendor({ name: 'No GPS', zoneIds: [northZone._id] }));
  await Booking.create(makeBooking(NORTH, { zoneId: northZone._id }));

  const data = await runOverview({ days: '30' });

  assert.strictEqual(zoneRow(data, northZone).vendors, 1);
  assert.strictEqual(data.summary.unmappedVendors, 1, 'reported as unmapped, not as missing');
  assert.strictEqual(data.vendors.length, 0, 'but no pin is drawn at a fabricated position');
  assert.strictEqual(data.summary.bookingsInsideCoveragePct, 100);
});

test('demand outside every zone is flagged as unzoned, not merely unstaffed', async () => {
  // No zone resolved at booking time => nobody could ever be dispatched. Onboarding does not fix
  // this; drawing a zone does. It has to be distinguishable from "zone exists but has no vendor".
  await Vendor.create(makeVendor({ zoneIds: [northZone._id] }));
  await Booking.create([
    makeBooking(NORTH, { zoneId: northZone._id }),
    makeBooking({ lat: 26.9124, lng: 75.7873 }, { zoneId: null }) // Jaipur — outside both squares
  ]);

  const data = await runOverview({ days: '30', cellKm: '2' });

  assert.strictEqual(data.summary.unzonedBookings, 1);
  assert.strictEqual(data.summary.unzonedCells, 1);

  const orphan = data.cells.find((c) => c.zone === null);
  assert.ok(orphan, 'the orphan booking produced a cell');
  assert.strictEqual(orphan.severity, 'unzoned');
  assert.ok(data.gaps.some((c) => c.id === orphan.id), 'unzoned demand is reported as a gap');
});

test('coverage area counts staffed zones only, and unions nested ones instead of double counting', async () => {
  const staffedArea = async () => (await runOverview({ days: '30' })).summary.coverageAreaKm2;

  assert.strictEqual(await staffedArea(), 0, 'no vendors assigned yet, so nothing is covered');

  await Vendor.create(makeVendor({ zoneIds: [northZone._id] }));
  const oneZone = await staffedArea();
  // A 0.1 deg square at 22.7 N is about 11.06 km x 10.27 km ~= 114 km2.
  assert.ok(oneZone > 95 && oneZone < 135, `expected ~114 km2 for one zone, got ${oneZone}`);

  // A big square drawn around BOTH city zones — exactly the nesting shape in the live data,
  // where city zones sit inside a state-wide polygon. Summing polygon areas would count the
  // overlap twice; the shared measuring grid must not.
  const stateZone = await Zone.create({
    name: 'Statewide',
    coordinates: { type: 'Polygon', coordinates: square(75.8577, 22.62, 1.0) }
  });
  await Vendor.create(makeVendor({ zoneIds: [stateZone._id] }));

  const withState = await staffedArea();
  const stateAlone = (await runOverview({ days: '30' })).zones
    .find((z) => String(z._id) === String(stateZone._id)).areaKm2;

  assert.ok(withState < stateAlone + oneZone,
    `union (${withState}) must be less than the naive sum (${stateAlone + oneZone})`);
  assert.ok(withState >= stateAlone * 0.98,
    'the union still covers at least the containing zone');
});

test('vendors needed is a per-zone number driven by the observed load', async () => {
  // One vendor in north, 30 bookings there and 10 in the unstaffed south. Observed load is
  // 40 bookings / 1 serving vendor = 40, so north needs 0 more and south needs ceil(10/40) = 1.
  await Vendor.create(makeVendor({ zoneIds: [northZone._id] }));
  await Booking.create([
    ...Array.from({ length: 30 }, () => makeBooking(NORTH, { zoneId: northZone._id })),
    ...Array.from({ length: 10 }, () => makeBooking(SOUTH, { zoneId: southZone._id }))
  ]);

  const data = await runOverview({ days: '30' });

  assert.strictEqual(data.summary.bookingsPerVendor, 40);
  assert.strictEqual(zoneRow(data, northZone).recommendedVendors, 0);
  assert.strictEqual(zoneRow(data, southZone).recommendedVendors, 1);
  assert.strictEqual(zoneRow(data, southZone).status, 'critical', 'demand with zero vendors assigned');
  assert.strictEqual(data.summary.recommendedVendorsTotal, 1);
});

test('demand nobody ever picked up is counted as unserved', async () => {
  await Booking.create([
    // Closed out because the search found nobody.
    makeBooking(NORTH, { zoneId: northZone._id, status: BOOKING_STATUS.NO_VENDORS, vendorId: null }),
    // Cancelled before any vendor was ever attached.
    makeBooking(NORTH, { zoneId: northZone._id, status: BOOKING_STATUS.CANCELLED, vendorId: null }),
    // Cancelled AFTER a vendor took it — served demand that fell through, not a coverage gap.
    makeBooking(NORTH, { zoneId: northZone._id, status: BOOKING_STATUS.CANCELLED, vendorId: new mongoose.Types.ObjectId() }),
    makeBooking(NORTH, { zoneId: northZone._id, status: BOOKING_STATUS.COMPLETED, vendorId: new mongoose.Types.ObjectId() })
  ]);

  const data = await runOverview({ days: '30' });

  assert.strictEqual(data.summary.totalBookings, 4);
  assert.strictEqual(data.summary.unservedBookings, 2, 'only the two that never had a vendor count');
  assert.strictEqual(data.summary.completedBookings, 1);
});

test('pending vendors are excluded from supply unless explicitly included', async () => {
  await Vendor.create(makeVendor({
    approvalStatus: VENDOR_STATUS.PENDING,
    zoneIds: [northZone._id]
  }));

  const approvedOnly = await runOverview({ days: '30' });
  assert.strictEqual(approvedOnly.summary.totalVendors, 0);
  assert.strictEqual(zoneRow(approvedOnly, northZone).vendors, 0);

  const withPending = await runOverview({ days: '30', includeUnapproved: 'true' });
  assert.strictEqual(withPending.summary.totalVendors, 1);
  assert.strictEqual(zoneRow(withPending, northZone).vendors, 1);
});

test('bookings outside the reporting window are ignored', async () => {
  const oldDate = new Date();
  oldDate.setDate(oldDate.getDate() - 120);

  await Booking.create(makeBooking(NORTH, { zoneId: northZone._id }));
  const outOfWindow = await Booking.create(makeBooking(NORTH, { zoneId: northZone._id }));
  // createdAt is managed by `timestamps: true`, which makes Mongoose ignore an attempt to set it
  // through the ODM — backdate through the raw driver instead.
  await Booking.collection.updateOne({ _id: outOfWindow._id }, { $set: { createdAt: oldDate } });

  const recent = await runOverview({ days: '30' });
  assert.strictEqual(recent.summary.totalBookings, 1, 'only the recent booking is in range');

  const wide = await runOverview({ days: '365' });
  assert.strictEqual(wide.summary.totalBookings, 2, 'both are in range over a year');
});
