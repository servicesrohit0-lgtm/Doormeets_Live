const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');
const Zone = require('../../models/Zone');
const User = require('../../models/User');
const { BOOKING_STATUS, VENDOR_STATUS } = require('../../utils/constants');
const {
  getBookingQueryFilter,
  getVendorQueryFilter,
  getAdminZoneScope
} = require('../../utils/adminFilterHelper');
const { polygonArea } = require('../../services/zoneService');

/**
 * Supply / demand heatmap for the admin panel.
 *
 * SUPPLY IS ZONES, NOT RADIUS. This platform dispatches on zone membership: vendorMatchService
 * gates eligibility on the admin's `zoneIds` assignment (falling back to the legacy `zoneId` only
 * for vendors who have no assignment), and locationService computes distance purely to ORDER the
 * eligible vendors — never to filter them. `settings.serviceRange` is written at signup and
 * editable by the vendor, but no dispatch code reads it. So a vendor assigned to a zone serves
 * that whole polygon, and a vendor sitting 500 m outside a zone they are not assigned to will
 * never be offered its jobs. Measuring coverage as a circle around each vendor would describe a
 * system this codebase does not have.
 *
 * Two questions this answers:
 *   1. SUPPLY  — which service zones have vendors assigned, how many, and how much ground do
 *      those staffed zones actually cover.
 *   2. DEMAND  — where the bookings came from, and which of them the platform failed to serve.
 *
 * Demand is binned onto a lat/lng grid for the map. Each cell inherits the zone its own bookings
 * resolved into at creation time (`Booking.zoneId`, set by zoneService with the same
 * smallest-zone-wins rule dispatch uses) — so cell attribution is not re-derived here, it is the
 * exact value the dispatcher acted on. A cell whose bookings have no zone at all is demand
 * sitting outside every service zone: the strongest signal on the page, because no amount of
 * onboarding fixes it until somebody draws a zone there.
 */

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LNG_EQUATOR = 111.320;
const DEFAULT_CELL_KM = 2;
const MIN_CELL_KM = 1;
const MAX_CELL_KM = 25;
const MAX_CELLS_RETURNED = 4000;
const MAX_GAPS_RETURNED = 100;
const MAX_VENDOR_PINS = 3000;
const MAX_USER_PINS = 3000;
// Ceiling on cells tested while measuring zone area. Exceeding it coarsens the measuring grid
// rather than melting the box — a state-sized polygon at 1 km resolution is millions of cells.
const AREA_RASTER_BUDGET = 400_000;
const MIN_AREA_GRID_KM = 0.5;
const MAX_AREA_GRID_KM = 25;
// A booking still "searching" this long after creation was never picked up by anyone.
const STALE_SEARCH_HOURS = 6;
const DEFAULT_WINDOW_DAYS = 30;

const REVENUE_STATUSES = [BOOKING_STATUS.COMPLETED];

const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * A vendor's position, for the map pin only — it has no bearing on what they are allowed to
 * serve. [0,0] is the schema default for geoLocation, not a real place.
 */
const resolveVendorPoint = (vendor) => {
  const candidates = [
    [vendor.location?.lat, vendor.location?.lng],
    [vendor.address?.lat, vendor.address?.lng],
    [vendor.geoLocation?.coordinates?.[1], vendor.geoLocation?.coordinates?.[0]]
  ];

  for (const [rawLat, rawLng] of candidates) {
    const lat = toNumber(rawLat);
    const lng = toNumber(rawLng);
    if (lat === null || lng === null) continue;
    if (lat === 0 && lng === 0) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    return { lat, lng };
  }
  return null;
};

/**
 * "Is this vendor authorised to work in this zone?" — a direct mirror of
 * vendorMatchService.zoneMatchCondition. The admin's `zoneIds` assignment wins outright once it
 * exists; the legacy `zoneId` (which the vendor's own address screen overwrites from their GPS)
 * is consulted only for vendors who were never assigned. Any drift between this and the matcher
 * would make the heatmap describe a different dispatcher than the live one.
 */
const vendorServesZone = (vendor, zoneIdStr) => {
  const assigned = (vendor.zoneIds || []).map(String);
  if (assigned.length > 0) return assigned.includes(zoneIdStr);
  return vendor.zoneId ? String(vendor.zoneId) === zoneIdStr : false;
};

const hasAnyZoneAssignment = (vendor) =>
  (vendor.zoneIds || []).length > 0 || !!vendor.zoneId;

// ── Polygon geometry ─────────────────────────────────────────────────────────────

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

/** GeoJSON polygon: ring 0 is the outline, any further rings are holes. */
const pointInZone = (lng, lat, rings) => {
  if (!Array.isArray(rings) || rings.length === 0) return false;
  if (!pointInRing(lng, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lng, lat, rings[i])) return false;
  }
  return true;
};

const ringBounds = (ring) => {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lng, lat] of ring) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return { minLat, maxLat, minLng, maxLng };
};

/**
 * Ground area of the staffed zones, measured by rasterising them onto a shared grid and counting
 * distinct covered cells.
 *
 * Summing each polygon's own area would be wrong on this data: zones NEST here (the city zones
 * around Gondia are drawn inside a state-wide Maharashtra polygon), so a plain sum double-counts
 * every overlap. A shared grid unions them instead, and gets holes right for free. It runs on its
 * own grid, independent of the demand grid, so measuring a large zone never coarsens the map the
 * admin asked for.
 */
const measureZoneArea = (zones) => {
  const rings = zones.map((z) => z.coordinates?.coordinates).filter((r) => Array.isArray(r) && r.length);
  if (rings.length === 0) return { areaKm2: 0, gridKm: MIN_AREA_GRID_KM };

  const boxes = rings.map((r) => ringBounds(r[0]));
  const meanLat = boxes.reduce((s, b) => s + (b.minLat + b.maxLat) / 2, 0) / boxes.length;
  const kmPerDegLng = Math.max(KM_PER_DEG_LNG_EQUATOR * Math.cos((meanLat * Math.PI) / 180), 1);

  // Widen the measuring grid until the total bounding-box sweep fits the budget.
  let gridKm = MIN_AREA_GRID_KM;
  const projectedCells = () =>
    boxes.reduce((sum, b) => {
      const rows = ((b.maxLat - b.minLat) * KM_PER_DEG_LAT) / gridKm + 1;
      const cols = ((b.maxLng - b.minLng) * kmPerDegLng) / gridKm + 1;
      return sum + rows * cols;
    }, 0);
  while (gridKm < MAX_AREA_GRID_KM && projectedCells() > AREA_RASTER_BUDGET) gridKm *= 2;

  const latStep = gridKm / KM_PER_DEG_LAT;
  const lngStep = gridKm / kmPerDegLng;
  const covered = new Set();

  rings.forEach((zoneRings, index) => {
    const box = boxes[index];
    const rowStart = Math.floor(box.minLat / latStep);
    const rowEnd = Math.floor(box.maxLat / latStep);
    const colStart = Math.floor(box.minLng / lngStep);
    const colEnd = Math.floor(box.maxLng / lngStep);

    for (let row = rowStart; row <= rowEnd; row += 1) {
      for (let col = colStart; col <= colEnd; col += 1) {
        const key = `${row}:${col}`;
        if (covered.has(key)) continue;
        if (pointInZone((col + 0.5) * lngStep, (row + 0.5) * latStep, zoneRings)) covered.add(key);
      }
    }
  });

  return { areaKm2: covered.size * gridKm * gridKm, gridKm };
};

/**
 * Resolves the requested reporting window. Defaults to the last 30 days because that is the
 * shortest span where "this area has demand but no vendor" is a trend and not a coincidence.
 */
const resolveDateRange = ({ startDate, endDate, days }) => {
  const end = endDate ? new Date(endDate) : new Date();
  if (Number.isNaN(end.getTime())) throw new Error('Invalid endDate');
  end.setHours(23, 59, 59, 999);

  let start;
  if (startDate) {
    start = new Date(startDate);
    if (Number.isNaN(start.getTime())) throw new Error('Invalid startDate');
  } else {
    const windowDays = clamp(parseInt(days, 10) || DEFAULT_WINDOW_DAYS, 1, 730);
    start = new Date(end);
    start.setDate(start.getDate() - windowDays);
  }
  start.setHours(0, 0, 0, 0);

  return { start, end };
};

/**
 * Demand the platform never fulfilled. Three shapes of it:
 *   - explicitly closed as `no_vendors`
 *   - cancelled/rejected while no vendor had ever been attached
 *   - still hunting for a vendor hours after it was raised
 * Everything else (cancelled by the customer after assignment, etc.) is served demand.
 */
const buildUnservedExpr = (staleBefore) => ({
  $cond: [
    {
      $or: [
        { $eq: ['$status', BOOKING_STATUS.NO_VENDORS] },
        {
          $and: [
            { $in: ['$status', [BOOKING_STATUS.CANCELLED, BOOKING_STATUS.REJECTED]] },
            { $eq: [{ $ifNull: ['$vendorId', null] }, null] }
          ]
        },
        {
          $and: [
            { $in: ['$status', [BOOKING_STATUS.SEARCHING, BOOKING_STATUS.REQUESTED]] },
            { $lt: ['$createdAt', staleBefore] }
          ]
        }
      ]
    },
    1,
    0
  ]
});

const cellKey = (row, col) => `${row}:${col}`;

const severityOf = ({ bookings, zone, zoneVendors, unserved, targetLoad }) => {
  if (!zone) return bookings > 0 ? 'unzoned' : 'none';
  if (bookings === 0) return zoneVendors > 0 ? 'idle' : 'none';
  if (zoneVendors === 0) return 'critical';
  const load = bookings / zoneVendors;
  if (unserved > 0 && load > targetLoad * 1.5) return 'high';
  if (load > targetLoad * 1.5 || unserved > 0) return 'medium';
  return 'healthy';
};

/**
 * GET /api/admin/heatmap/overview
 *
 * Query: startDate, endDate, days, cellKm, category, categoryId, zoneId, includeUnapproved
 */
const getHeatmapOverview = async (req, res) => {
  try {
    const { category, categoryId, zoneId, cellKm: requestedCellKm, includeUnapproved } = req.query;
    const { start, end } = resolveDateRange(req.query);
    const staleBefore = new Date(Date.now() - STALE_SEARCH_HOURS * 60 * 60 * 1000);

    const [bookingScope, vendorScope, zoneScope] = await Promise.all([
      getBookingQueryFilter(req.user),
      getVendorQueryFilter(req.user),
      getAdminZoneScope(req.user)
    ]);

    // ── Zones: the unit of both supply and assignment ──────────────────────────────
    const zoneQuery = {};
    if (!zoneScope.isSuperAdmin && zoneScope.zoneIds.length > 0) {
      zoneQuery._id = { $in: zoneScope.zoneIds };
    }
    if (zoneId) zoneQuery._id = zoneId;

    const zoneDocs = await Zone.find(zoneQuery)
      .select('name isActive coordinates displayOrder')
      .lean();

    // ── Vendors ───────────────────────────────────────────────────────────────────
    const vendorQuery = {
      isDeleted: { $ne: true },
      isActive: true,
      ...(includeUnapproved === 'true' ? {} : { approvalStatus: VENDOR_STATUS.APPROVED })
    };
    if (zoneId) {
      vendorQuery.$or = [{ zoneIds: zoneId }, { zoneId }];
    }

    const vendorDocs = await Vendor.find({ $and: [vendorScope, vendorQuery] })
      .select(
        'name businessName phone address location geoLocation categories service ' +
        'isOnline availability workStatus rating completedJobs totalJobs zoneId zoneIds approvalStatus currentLevel'
      )
      .lean();

    // Bookings carry the category *title*; a vendor row may carry the title or the id, because
    // signup writes ids into both fields and the vendor profile screen writes titles. Match on
    // either so filtering by a category never silently reports zero supply.
    const categoryTokens = new Set([category, categoryId].filter(Boolean).map(String));
    const matchesCategory = (doc) => {
      if (categoryTokens.size === 0) return true;
      const owned = [...(doc.categories || []), ...(doc.service || [])].map(String);
      return owned.some((c) => categoryTokens.has(c));
    };

    const eligibleVendors = vendorDocs.filter(matchesCategory);

    // Supply per zone, using the dispatcher's own authorisation rule.
    const zoneVendorCounts = new Map();
    const servingVendorIds = new Set();
    for (const zone of zoneDocs) {
      const id = String(zone._id);
      let count = 0;
      for (const vendor of eligibleVendors) {
        if (vendorServesZone(vendor, id)) {
          count += 1;
          servingVendorIds.add(String(vendor._id));
        }
      }
      zoneVendorCounts.set(id, count);
    }

    // Map pins are a convenience, not the supply model — a vendor with no coordinates still
    // serves every zone they are assigned to.
    const vendorPins = [];
    for (const doc of eligibleVendors) {
      if (vendorPins.length >= MAX_VENDOR_PINS) break;
      const point = resolveVendorPoint(doc);
      if (!point) continue;
      vendorPins.push({
        _id: doc._id,
        name: doc.name,
        businessName: doc.businessName || null,
        phone: doc.phone || null,
        lat: point.lat,
        lng: point.lng,
        isOnline: !!doc.isOnline,
        availability: doc.availability || 'OFFLINE',
        rating: doc.rating || 0,
        completedJobs: doc.completedJobs || 0,
        level: doc.currentLevel || null,
        zoneCount: (doc.zoneIds || []).length || (doc.zoneId ? 1 : 0)
      });
    }

    const vendorsWithoutZone = eligibleVendors.filter((v) => !hasAnyZoneAssignment(v)).length;
    const unmappedVendors = eligibleVendors.length - vendorPins.length;

    // ── Users — plotted at their own DEFAULT address, not the address a booking happened to use.
    // `zoneDocs` is already narrowed to the single selected zone when `zoneId` is passed, so
    // testing each user's point against it doubles as the "only this zone's users" filter the
    // admin asked for — no separate query path needed for the filtered vs. unfiltered case.
    const userDocs = await User.find(
      { 'addresses.0': { $exists: true } },
      { name: 1, phone: 1, addresses: 1 }
    ).lean();

    const userPins = [];
    const zoneUserCounts = new Map();
    for (const user of userDocs) {
      if (userPins.length >= MAX_USER_PINS) break;
      const addresses = user.addresses || [];
      if (addresses.length === 0) continue;
      const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];

      const lat = toNumber(defaultAddr.lat);
      const lng = toNumber(defaultAddr.lng);
      if (lat === null || lng === null) continue;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

      // Zones NEST in this data (a city zone drawn inside a state-wide one), so a point can sit
      // inside more than one polygon at once. Collecting every match and ranking by area — same
      // rule zoneService.findZoneByLocation uses for the live dispatcher — instead of taking
      // whichever zone happens to come first in query order keeps a user's zone attribution here
      // consistent with the zone their own bookings would actually resolve into.
      const containingZones = zoneDocs.filter((zone) => {
        const rings = zone.coordinates?.coordinates;
        return rings && pointInZone(lng, lat, rings);
      });
      let matchedZone = null;
      if (containingZones.length > 0) {
        matchedZone = [...containingZones].sort((a, b) => {
          const areaDiff = polygonArea(a) - polygonArea(b);
          if (areaDiff !== 0) return areaDiff;
          const orderDiff = (a.displayOrder || 0) - (b.displayOrder || 0);
          if (orderDiff !== 0) return orderDiff;
          return String(a._id).localeCompare(String(b._id));
        })[0];
      }

      // A specific zone is selected (zoneDocs holds only that one zone) — only plot users whose
      // default address actually falls inside it, exactly like the vendor-supply query above.
      if (zoneId && !matchedZone) continue;

      if (matchedZone) {
        const zoneKey = String(matchedZone._id);
        zoneUserCounts.set(zoneKey, (zoneUserCounts.get(zoneKey) || 0) + 1);
      }

      userPins.push({
        _id: user._id,
        name: user.name || null,
        phone: user.phone || null,
        lat,
        lng,
        address: {
          addressLine1: defaultAddr.addressLine1 || null,
          addressLine2: defaultAddr.addressLine2 || null,
          city: defaultAddr.city || null,
          state: defaultAddr.state || null,
          pincode: defaultAddr.pincode || null,
          type: defaultAddr.type || 'home'
        },
        zone: matchedZone ? { _id: matchedZone._id, name: matchedZone.name } : null
      });
    }

    // ── Demand grid ───────────────────────────────────────────────────────────────
    const cellKm = clamp(toNumber(requestedCellKm) || DEFAULT_CELL_KM, MIN_CELL_KM, MAX_CELL_KM);
    // Longitude degrees are narrower away from the equator, so the step is widened by 1/cos(lat)
    // to keep a cell roughly square on the ground. The reference latitude comes from the zones in
    // scope, falling back to the vendor pins.
    const latSamples = zoneDocs
      .map((z) => z.coordinates?.coordinates?.[0])
      .filter(Boolean)
      .map((ring) => (ringBounds(ring).minLat + ringBounds(ring).maxLat) / 2);
    const refLat = latSamples.length
      ? latSamples.reduce((a, b) => a + b, 0) / latSamples.length
      : vendorPins.length
        ? vendorPins.reduce((s, v) => s + v.lat, 0) / vendorPins.length
        : 0;
    const latStep = cellKm / KM_PER_DEG_LAT;
    const lngStep = cellKm / Math.max(KM_PER_DEG_LNG_EQUATOR * Math.cos((refLat * Math.PI) / 180), 1);

    const demandMatch = {
      createdAt: { $gte: start, $lte: end },
      'address.lat': { $ne: null, $gte: -90, $lte: 90 },
      'address.lng': { $ne: null, $gte: -180, $lte: 180 }
    };
    if (category) demandMatch.serviceCategory = category;
    if (zoneId) demandMatch.zoneId = zoneId;

    const unservedExpr = buildUnservedExpr(staleBefore);
    const revenueExpr = { $cond: [{ $in: ['$status', REVENUE_STATUSES] }, { $ifNull: ['$finalAmount', 0] }, 0] };

    const cellDocs = await Booking.aggregate([
      { $match: { $and: [bookingScope, demandMatch] } },
      {
        // Keyed on the grid cell plus the descriptive dimensions — including the zone the
        // dispatcher itself resolved this booking into — so the second pass can rebuild
        // "which zone / which pincode / which service" without a second trip through the data.
        $group: {
          _id: {
            row: { $floor: { $divide: ['$address.lat', latStep] } },
            col: { $floor: { $divide: ['$address.lng', lngStep] } },
            city: '$address.city',
            pincode: '$address.pincode',
            category: '$serviceCategory',
            zone: '$zoneId'
          },
          bookings: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0] } },
          unserved: { $sum: unservedExpr },
          revenue: { $sum: revenueExpr },
          latSum: { $sum: '$address.lat' },
          lngSum: { $sum: '$address.lng' }
        }
      },
      {
        $group: {
          _id: { row: '$_id.row', col: '$_id.col' },
          bookings: { $sum: '$bookings' },
          completed: { $sum: '$completed' },
          unserved: { $sum: '$unserved' },
          revenue: { $sum: '$revenue' },
          latSum: { $sum: '$latSum' },
          lngSum: { $sum: '$lngSum' },
          breakdown: {
            $push: {
              city: '$_id.city',
              pincode: '$_id.pincode',
              category: '$_id.category',
              zone: '$_id.zone',
              bookings: '$bookings'
            }
          }
        }
      },
      { $sort: { bookings: -1 } },
      { $limit: MAX_CELLS_RETURNED }
    ]).allowDiskUse(true);

    const zoneById = new Map(zoneDocs.map((z) => [String(z._id), z]));

    // ── Merge demand with zone supply ─────────────────────────────────────────────
    const totals = { bookings: 0, completed: 0, unserved: 0, revenue: 0, coveredBookings: 0, unzonedBookings: 0 };
    const areaTotals = new Map();
    const categoryTotals = new Map();
    const zoneDemand = new Map();

    const merged = cellDocs.map((doc) => {
      const { row, col } = doc._id;
      const key = cellKey(row, col);

      let topArea = null;
      let topZoneId = null;
      let topZoneBookings = 0;
      const cellCategories = new Map();
      const cellZones = new Map();

      for (const entry of doc.breakdown) {
        const label = [entry.city, entry.pincode].filter(Boolean).join(' · ') || 'Unknown area';
        const areaRow = areaTotals.get(label) || {
          label,
          city: entry.city || null,
          pincode: entry.pincode || null,
          bookings: 0,
          unserved: 0,
          revenue: 0
        };
        areaRow.bookings += entry.bookings;
        areaTotals.set(label, areaRow);

        if (!topArea || entry.bookings > topArea.bookings) {
          topArea = { label, city: entry.city || null, pincode: entry.pincode || null, bookings: entry.bookings };
        }

        if (entry.category) {
          cellCategories.set(entry.category, (cellCategories.get(entry.category) || 0) + entry.bookings);
          categoryTotals.set(entry.category, (categoryTotals.get(entry.category) || 0) + entry.bookings);
        }

        const zoneKey = entry.zone ? String(entry.zone) : '__none__';
        cellZones.set(zoneKey, (cellZones.get(zoneKey) || 0) + entry.bookings);
        if (cellZones.get(zoneKey) > topZoneBookings) {
          topZoneBookings = cellZones.get(zoneKey);
          topZoneId = entry.zone ? String(entry.zone) : null;
        }
      }

      // Roll demand up per zone from the same pass.
      for (const [zoneKey, count] of cellZones.entries()) {
        const bucket = zoneDemand.get(zoneKey) || { bookings: 0, unserved: 0, revenue: 0 };
        bucket.bookings += count;
        zoneDemand.set(zoneKey, bucket);
      }
      const dominantKey = topZoneId || '__none__';
      const dominantBucket = zoneDemand.get(dominantKey);
      if (dominantBucket) {
        dominantBucket.unserved += doc.unserved;
        dominantBucket.revenue += doc.revenue;
      }

      const zone = topZoneId ? zoneById.get(topZoneId) : null;
      const zoneVendors = topZoneId ? (zoneVendorCounts.get(topZoneId) || 0) : 0;

      totals.bookings += doc.bookings;
      totals.completed += doc.completed;
      totals.unserved += doc.unserved;
      totals.revenue += doc.revenue;
      if (!topZoneId) totals.unzonedBookings += doc.bookings;
      else if (zoneVendors > 0) totals.coveredBookings += doc.bookings;

      const areaRow = topArea ? areaTotals.get(topArea.label) : null;
      if (areaRow) {
        areaRow.unserved += doc.unserved;
        areaRow.revenue += doc.revenue;
      }

      return {
        id: key,
        row,
        col,
        lat: doc.latSum / doc.bookings,
        lng: doc.lngSum / doc.bookings,
        bounds: {
          south: row * latStep,
          north: (row + 1) * latStep,
          west: col * lngStep,
          east: (col + 1) * lngStep
        },
        bookings: doc.bookings,
        completed: doc.completed,
        unserved: doc.unserved,
        revenue: Math.round(doc.revenue),
        zone: zone ? { _id: zone._id, name: zone.name, isActive: zone.isActive } : null,
        zoneVendors,
        area: topArea ? { label: topArea.label, city: topArea.city, pincode: topArea.pincode } : null,
        topCategories: [...cellCategories.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([name, count]) => ({ name, bookings: count }))
      };
    });

    // ── Scoring ───────────────────────────────────────────────────────────────────
    // Target load = what one vendor actually absorbs on this platform in this window. Using the
    // observed average rather than a made-up constant keeps "vendors needed" honest.
    const targetLoad = Math.max(totals.bookings / Math.max(servingVendorIds.size, 1), 1);

    let maxRawScore = 0;
    for (const cell of merged) {
      // Unserved demand counts double — proven lost revenue, not just volume. Demand outside
      // every zone is scored as if it had no vendors at all, because it does.
      const scarcity = 1 / (1 + (cell.zone ? cell.zoneVendors : 0));
      cell._raw = (cell.bookings + cell.unserved * 2) * scarcity;
      if (cell._raw > maxRawScore) maxRawScore = cell._raw;
    }

    for (const cell of merged) {
      cell.gapScore = maxRawScore > 0 ? Math.round((cell._raw / maxRawScore) * 100) : 0;
      cell.severity = severityOf({
        bookings: cell.bookings,
        zone: cell.zone,
        zoneVendors: cell.zoneVendors,
        unserved: cell.unserved,
        targetLoad
      });
      // Deliberately no per-cell "vendors needed": you cannot onboard a vendor into a 2 km
      // square. Assignment happens per zone, so the actionable number lives on the zone rows.
      cell.bookingsPerZoneVendor = cell.zoneVendors > 0
        ? Number((cell.bookings / cell.zoneVendors).toFixed(1))
        : null;
      delete cell._raw;
    }

    const gaps = merged
      .filter((c) => ['unzoned', 'critical', 'high', 'medium'].includes(c.severity))
      .sort((a, b) => b.gapScore - a.gapScore || b.unserved - a.unserved)
      .slice(0, MAX_GAPS_RETURNED);

    const hotspots = [...merged].sort((a, b) => b.bookings - a.bookings).slice(0, 10);

    // ── Zone roll-up: the actionable unit ─────────────────────────────────────────
    const zones = zoneDocs
      .map((zone) => {
        const id = String(zone._id);
        const stats = zoneDemand.get(id) || { bookings: 0, unserved: 0, revenue: 0 };
        const vendors = zoneVendorCounts.get(id) || 0;
        const load = vendors > 0 ? stats.bookings / vendors : null;
        const recommendedVendors = Math.max(0, Math.ceil(stats.bookings / targetLoad) - vendors);

        return {
          _id: zone._id,
          name: zone.name,
          isActive: zone.isActive,
          coordinates: zone.coordinates,
          areaKm2: Math.round(measureZoneArea([zone]).areaKm2),
          vendors,
          users: zoneUserCounts.get(id) || 0,
          bookings: stats.bookings,
          unserved: stats.unserved,
          revenue: Math.round(stats.revenue),
          bookingsPerVendor: load === null ? null : Number(load.toFixed(1)),
          recommendedVendors,
          status: !zone.isActive
            ? 'inactive'
            : vendors === 0 && stats.bookings > 0
              ? 'critical'
              : vendors === 0
                ? 'unstaffed'
                : load !== null && load > targetLoad * 1.5
                  ? 'understaffed'
                  : stats.bookings === 0
                    ? 'idle'
                    : 'healthy'
        };
      })
      .sort((a, b) => b.recommendedVendors - a.recommendedVendors || b.bookings - a.bookings);

    const activeZones = zoneDocs.filter((z) => z.isActive);
    const staffedZones = activeZones.filter((z) => (zoneVendorCounts.get(String(z._id)) || 0) > 0);
    const coverage = measureZoneArea(staffedZones);
    const servicedArea = measureZoneArea(activeZones);

    const topAreas = [...areaTotals.values()].sort((a, b) => b.bookings - a.bookings).slice(0, 15);

    return res.status(200).json({
      success: true,
      data: {
        meta: {
          startDate: start,
          endDate: end,
          cellKm,
          refLat,
          areaGridKm: coverage.gridKm,
          supplyModel: 'zone',
          category: category || null,
          categoryId: categoryId || null,
          zoneId: zoneId || null,
          cellsReturned: merged.length,
          truncated: cellDocs.length >= MAX_CELLS_RETURNED,
          generatedAt: new Date()
        },
        summary: {
          totalVendors: eligibleVendors.length,
          onlineVendors: eligibleVendors.filter((v) => v.isOnline).length,
          servingVendors: servingVendorIds.size,
          vendorsWithoutZone,
          unmappedVendors,
          mappedUsers: userPins.length,
          zonesTotal: activeZones.length,
          zonesStaffed: staffedZones.length,
          coverageAreaKm2: Math.round(coverage.areaKm2),
          servicedAreaKm2: Math.round(servicedArea.areaKm2),
          totalBookings: totals.bookings,
          completedBookings: totals.completed,
          unservedBookings: totals.unserved,
          revenue: Math.round(totals.revenue),
          bookingsInsideCoveragePct: totals.bookings
            ? Number(((totals.coveredBookings / totals.bookings) * 100).toFixed(1))
            : 0,
          unzonedBookings: totals.unzonedBookings,
          demandCells: merged.length,
          criticalCells: merged.filter((c) => c.severity === 'critical').length,
          unzonedCells: merged.filter((c) => c.severity === 'unzoned').length,
          bookingsPerVendor: Number(targetLoad.toFixed(1)),
          // Zone shortfalls, plus what the unzoned demand would need once a zone exists for it.
          recommendedVendorsTotal:
            zones.reduce((sum, z) => sum + z.recommendedVendors, 0) +
            Math.ceil(totals.unzonedBookings / targetLoad)
        },
        vendors: vendorPins,
        users: userPins,
        cells: merged,
        gaps,
        hotspots,
        topAreas,
        zones,
        categories: [...categoryTotals.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([name, bookings]) => ({ name, bookings }))
      }
    });
  } catch (error) {
    console.error('[AdminHeatmap] getHeatmapOverview failed:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to build coverage heatmap'
    });
  }
};

module.exports = { getHeatmapOverview };
