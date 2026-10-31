const Zone = require('../models/Zone');

/**
 * Calculates distance between two coordinates using the Haversine formula
 */
const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371; // Earth's radius in kilometers
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

/**
 * Calculates the centroid of a GeoJSON Polygon (first ring)
 */
const calculatePolygonCentroid = (polygonCoordinates) => {
  if (!polygonCoordinates || !polygonCoordinates[0] || polygonCoordinates[0].length === 0) {
    return null;
  }
  // The first ring represents the exterior boundary of the polygon
  const exteriorRing = polygonCoordinates[0];
  let sumLng = 0;
  let sumLat = 0;
  let count = 0;

  // Average the coordinates. In GeoJSON, a coordinate is [lng, lat]
  for (let i = 0; i < exteriorRing.length; i++) {
    // Standard GeoJSON polygons repeat the first point at the end, so we can ignore the last point if it repeats the first
    if (i === exteriorRing.length - 1 && exteriorRing[i][0] === exteriorRing[0][0] && exteriorRing[i][1] === exteriorRing[0][1]) {
      continue;
    }
    sumLng += exteriorRing[i][0];
    sumLat += exteriorRing[i][1];
    count++;
  }

  if (count === 0) return null;

  return {
    lng: sumLng / count,
    lat: sumLat / count
  };
};

/**
 * Approximate area of a polygon's exterior ring, used only to RANK nested zones.
 *
 * Longitude is scaled by cos(mean latitude) so degrees are comparable in both axes, then the
 * shoelace formula gives a planar area. That is not a true geodesic area, but it is monotone
 * for polygons in the same region, which is all the ranking needs.
 */
const ringArea = (ring) => {
  if (!Array.isArray(ring) || ring.length < 3) return Infinity;
  const meanLat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const k = Math.cos((meanLat * Math.PI) / 180);
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] * k) * ring[i][1] - (ring[i][0] * k) * ring[j][1];
  }
  return Math.abs(sum / 2);
};

const polygonArea = (zone) => {
  const rings = zone && zone.coordinates && zone.coordinates.coordinates;
  return Array.isArray(rings) && rings.length ? ringArea(rings[0]) : Infinity;
};

/**
 * Finds the zone a point [lng, lat] belongs to.
 *
 * Zones NEST. A district zone drawn inside a state-wide zone means a point in that district
 * intersects BOTH polygons. This used to be `Zone.findOne(...)`, which returns whichever
 * document the query planner happens to reach first — an arbitrary choice between the two.
 *
 * That is not a theoretical risk; it is the live data. "Kudwa, Gondia", "Jaistambh, Gondia",
 * "Tirora, Gondia" and "Amgaon, Gondia" are all drawn inside a state-wide "Maharashtra" zone,
 * and every vendor is assigned to a *city* zone — no vendor is assigned to "Maharashtra". So
 * whenever findOne returned the state polygon, the booking's zone had zero assigned vendors
 * and went straight to pending_admin, while the vendor's assignment looked perfectly correct
 * in the database. The behaviour was unstable rather than always-broken, which is exactly why
 * it presented as "the zone id is stored but it doesn't work".
 *
 * The rule now: when several active zones contain the point, the SMALLEST one wins. The most
 * specific zone an admin drew is the one they meant, and a nested zone is always smaller than
 * the zone containing it. Ties break on displayOrder then _id so the result is stable across
 * calls rather than dependent on document order.
 *
 * @param {Number} lat - Latitude
 * @param {Number} lng - Longitude
 * @returns {Promise<Object|null>} The matched zone or null
 */
const findZoneByLocation = async (lat, lng) => {
  try {
    // App Store review account (admin toggle): always the Kudwa zone. See utils/reviewerZoneOverride.js
    const forcedZone = require('../utils/reviewerZoneOverride').getForcedZone();
    if (forcedZone) return forcedZone;

    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return null;
    }

    const matches = await Zone.find({
      isActive: true,
      coordinates: {
        $geoIntersects: {
          $geometry: {
            type: 'Point',
            coordinates: [lng, lat] // GeoJSON format [longitude, latitude]
          }
        }
      }
    });

    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];

    const ranked = [...matches].sort((a, b) => {
      const areaDiff = polygonArea(a) - polygonArea(b);
      if (areaDiff !== 0) return areaDiff;
      const orderDiff = (a.displayOrder || 0) - (b.displayOrder || 0);
      if (orderDiff !== 0) return orderDiff;
      return String(a._id).localeCompare(String(b._id));
    });

    console.warn(
      `[ZoneService] Point (${lat}, ${lng}) falls inside ${matches.length} overlapping zones: ` +
      `${matches.map(z => `"${z.name}"`).join(', ')}. Using the most specific one: ` +
      `"${ranked[0].name}". If that is wrong, the zone polygons overlap in Admin → Zones and ` +
      'should be redrawn or deactivated.'
    );

    return ranked[0];
  } catch (error) {
    console.error('[ZoneService] findZoneByLocation error:', error);
    return null;
  }
};

/**
 * Finds the nearest active zone if a point is outside all zones
 * @param {Number} lat - Latitude
 * @param {Number} lng - Longitude
 * @returns {Promise<Object|null>} Nearest zone details and distance or null
 */
const findNearestZone = async (lat, lng) => {
  try {
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return null;
    }

    const activeZones = await Zone.find({ isActive: true });
    if (activeZones.length === 0) {
      return null;
    }

    let nearestZone = null;
    let minDistance = Infinity;

    for (const zone of activeZones) {
      const centroid = calculatePolygonCentroid(zone.coordinates.coordinates);
      if (!centroid) continue;

      const distance = calculateDistance(lat, lng, centroid.lat, centroid.lng);
      if (distance < minDistance) {
        minDistance = distance;
        nearestZone = {
          _id: zone._id,
          name: zone.name,
          distanceKm: parseFloat(distance.toFixed(2))
        };
      }
    }

    return nearestZone;
  } catch (error) {
    console.error('[ZoneService] findNearestZone error:', error);
    return null;
  }
};

module.exports = {
  findZoneByLocation,
  findNearestZone,
  calculatePolygonCentroid,
  polygonArea
};
