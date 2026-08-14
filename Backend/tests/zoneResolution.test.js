const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

/**
 * THE BUG (confirmed against live data)
 *
 * Zones nest. "Kudwa, Gondia", "Jaistambh, Gondia", "Tirora, Gondia" and "Amgaon, Gondia" are
 * each drawn INSIDE a state-wide "Maharashtra" zone, so a point in Gondia intersects two
 * polygons. findZoneByLocation used Zone.findOne(), which returns whichever document the query
 * planner reaches first — an arbitrary pick between the district and the state.
 *
 * Every vendor is assigned to a city zone; nobody is assigned to "Maharashtra". So each time
 * findOne returned the state polygon, the booking's zone had zero assigned vendors and went
 * straight to pending_admin, while the vendor's assignment looked perfectly correct in the
 * database. Unstable rather than always-broken — which is why it presented as "the zone id is
 * stored but it doesn't work".
 *
 * Rule under test: the SMALLEST containing zone wins, deterministically.
 */

// A square of `size` degrees centred on [lng, lat].
const square = (lng, lat, size) => {
  const h = size / 2;
  return [[
    [lng - h, lat - h], [lng + h, lat - h], [lng + h, lat + h], [lng - h, lat + h], [lng - h, lat - h]
  ]];
};

const zone = (name, lng, lat, size, extra = {}) => ({
  _id: `id-${name}`,
  name,
  isActive: true,
  displayOrder: 0,
  coordinates: { type: 'Polygon', coordinates: square(lng, lat, size) },
  ...extra
});

// Gondia sits at roughly (80.19 E, 21.46 N); Maharashtra spans several degrees around it.
const KUDWA = zone('Kudwa, Gondia', 80.19, 21.46, 0.05);
// Far enough from Kudwa not to overlap it — sibling city zones sit side by side, only the
// state polygon covers them both.
const JAISTAMBH = zone('Jaistambh, Gondia', 80.30, 21.46, 0.05);
const MAHARASHTRA = zone('Maharashtra', 76.5, 19.5, 9);
const INDORE = zone('Indore', 75.87, 22.71, 0.2);

let zonePool = [];

const pointInRing = (lng, lat, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
};

const ZoneStub = {
  find: async (query) => {
    const pt = query?.coordinates?.$geoIntersects?.$geometry?.coordinates;
    if (!pt) return zonePool.filter(z => z.isActive);
    const [lng, lat] = pt;
    return zonePool.filter(z => z.isActive && pointInRing(lng, lat, z.coordinates.coordinates[0]));
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('models/Zone')) return ZoneStub;
  return originalLoad(request, parent, isMain);
};

const { findZoneByLocation, polygonArea } = require('../services/zoneService');

test('THE BUG: a Gondia point inside the Maharashtra polygon resolves to Gondia', async () => {
  zonePool = [MAHARASHTRA, KUDWA];

  // Both polygons contain this point — that is the live data condition.
  const containing = await ZoneStub.find({
    coordinates: { $geoIntersects: { $geometry: { coordinates: [80.19, 21.46] } } }
  });
  assert.strictEqual(containing.length, 2, 'the point really is inside both zones');

  const resolved = await findZoneByLocation(21.46, 80.19);
  assert.strictEqual(resolved.name, 'Kudwa, Gondia',
    'the specific zone the vendors are assigned to must win, not the state-wide one');
});

test('the result does not depend on document order', async () => {
  // findOne returned whatever came first; the fix must be order-independent.
  zonePool = [MAHARASHTRA, KUDWA];
  const a = await findZoneByLocation(21.46, 80.19);
  zonePool = [KUDWA, MAHARASHTRA];
  const b = await findZoneByLocation(21.46, 80.19);
  assert.strictEqual(a.name, b.name);
  assert.strictEqual(a.name, 'Kudwa, Gondia');
});

test('each nested Gondia zone resolves to itself, not to its neighbour or the state', async () => {
  zonePool = [MAHARASHTRA, KUDWA, JAISTAMBH];
  assert.strictEqual((await findZoneByLocation(21.46, 80.19)).name, 'Kudwa, Gondia');
  assert.strictEqual((await findZoneByLocation(21.46, 80.30)).name, 'Jaistambh, Gondia');
});

test('a point inside only the state still resolves to the state', async () => {
  // Removing the ambiguity must not remove the fallback: a customer somewhere in Maharashtra
  // with no city zone still gets a zone (which may legitimately have no vendors).
  zonePool = [MAHARASHTRA, KUDWA];
  const resolved = await findZoneByLocation(19.5, 76.5);
  assert.strictEqual(resolved.name, 'Maharashtra');
});

test('non-overlapping zones are unaffected', async () => {
  zonePool = [MAHARASHTRA, KUDWA, INDORE];
  assert.strictEqual((await findZoneByLocation(22.71, 75.87)).name, 'Indore');
});

test('a point outside every zone returns null — never a guess', async () => {
  zonePool = [MAHARASHTRA, KUDWA, INDORE];
  assert.strictEqual(await findZoneByLocation(12.97, 77.59), null);
});

test('an inactive state zone cannot shadow anything', async () => {
  zonePool = [{ ...MAHARASHTRA, isActive: false }, KUDWA];
  assert.strictEqual((await findZoneByLocation(21.46, 80.19)).name, 'Kudwa, Gondia');
});

test('ties break deterministically instead of arbitrarily', async () => {
  const twinA = { ...zone('Twin A', 80.19, 21.46, 0.05), displayOrder: 2 };
  const twinB = { ...zone('Twin B', 80.19, 21.46, 0.05), displayOrder: 1 };
  zonePool = [twinA, twinB];
  const first = await findZoneByLocation(21.46, 80.19);
  zonePool = [twinB, twinA];
  const second = await findZoneByLocation(21.46, 80.19);
  assert.strictEqual(first.name, second.name, 'same input, same answer');
  assert.strictEqual(first.name, 'Twin B', 'lower displayOrder wins the tie');
});

test('bad or missing coordinates never crash the resolver', async () => {
  zonePool = [KUDWA];
  assert.strictEqual(await findZoneByLocation('21.46', 80.19), null);
  assert.strictEqual(await findZoneByLocation(undefined, undefined), null);
});

test('polygonArea ranks a nested zone below the one containing it', () => {
  assert.ok(polygonArea(KUDWA) < polygonArea(MAHARASHTRA));
  assert.strictEqual(polygonArea({}), Infinity, 'a zone with no polygon never wins');
});
