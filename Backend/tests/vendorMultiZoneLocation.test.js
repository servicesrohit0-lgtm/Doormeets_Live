const test = require('node:test');
const assert = require('node:assert');
const { calculateDistance } = require('../services/locationService');

const ZONE_A_ID = '65a000000000000000000001';
const ZONE_B_ID = '65a000000000000000000002';

// Zone A center (Vijay Nagar, Indore)
const ZONE_A_CENTER = { lat: 22.7532, lng: 75.8937 };
// Zone B center (Bhawarkua, Indore)
const ZONE_B_CENTER = { lat: 22.6926, lng: 75.8676 };

test('vendor zoneLocations resolution prioritizes matched zone pin over default address', () => {
  const vendor = {
    _id: 'v1',
    name: 'Multi-Zone Pro Vendor',
    address: { lat: 22.7196, lng: 75.8577, fullAddress: 'Rajwada, Indore (Default)' },
    zoneIds: [ZONE_A_ID, ZONE_B_ID],
    zoneLocations: [
      { zoneId: ZONE_A_ID, lat: 22.7550, lng: 75.8950, address: 'Vijay Nagar Branch' },
      { zoneId: ZONE_B_ID, lat: 22.6950, lng: 75.8690, address: 'Bhawarkua Branch' }
    ]
  };

  const resolveCoordinatesForZone = (v, matchedZoneId) => {
    let vLat = null;
    let vLng = null;
    if (Array.isArray(v.zoneLocations) && v.zoneLocations.length > 0 && matchedZoneId) {
      const targetZoneIdStr = matchedZoneId.toString();
      const matchedZLoc = v.zoneLocations.find(zl => zl && zl.zoneId && (zl.zoneId.toString() === targetZoneIdStr || (zl.zoneId._id && zl.zoneId._id.toString() === targetZoneIdStr)));
      if (matchedZLoc && Number.isFinite(matchedZLoc.lat) && Number.isFinite(matchedZLoc.lng)) {
        vLat = matchedZLoc.lat;
        vLng = matchedZLoc.lng;
      }
    }
    if (vLat === null || vLng === null) {
      vLat = v.location?.lat || v.address?.lat || null;
      vLng = v.location?.lng || v.address?.lng || null;
    }
    return { lat: vLat, lng: vLng };
  };

  const coordsInZoneA = resolveCoordinatesForZone(vendor, ZONE_A_ID);
  assert.strictEqual(coordsInZoneA.lat, 22.7550);
  assert.strictEqual(coordsInZoneA.lng, 75.8950);

  const distInZoneA = calculateDistance(ZONE_A_CENTER, coordsInZoneA);
  assert.ok(distInZoneA < 1, 'Vendor pin in Zone A is close (< 1km) to Zone A center');

  const coordsInZoneB = resolveCoordinatesForZone(vendor, ZONE_B_ID);
  assert.strictEqual(coordsInZoneB.lat, 22.6950);
  assert.strictEqual(coordsInZoneB.lng, 75.8690);

  const distInZoneB = calculateDistance(ZONE_B_CENTER, coordsInZoneB);
  assert.ok(distInZoneB < 1, 'Vendor pin in ZoneB is close (< 1km) to Zone B center');
});

test('vendor with missing zone-specific pin smoothly falls back to default vendor address', () => {
  const vendor = {
    _id: 'v2',
    name: 'Single Pin Vendor',
    address: { lat: 22.7196, lng: 75.8577, fullAddress: 'Rajwada, Indore' },
    zoneIJs: [ZONE_A_ID],
    zoneLocations: []
  };

  const resolveCoordinatesForZone = (v, matchedZoneId) => {
    let vLat = null;
    let vLng = null;
    if (Array.isArray(v.zoneLocations) && v.zoneLocations.length > 0 && matchedZoneId) {
      const targetZoneIdStr = matchedZoneId.toString();
      const matchedZLoc = v.zoneLocations.find(zl => zl && zl.zoneId && (zl.zoneId.toString() === targetZoneIdStr || (zl.zoneId._id && zl.zoneId._id.toString() === targetZoneIdStr)));
      if (matchedZLoc && Number.isFinite(matchedZLoc.lat) && Number.isFinite(matchedZLoc.lng)) {
        vLat = matchedZLoc.lat;
        vLng = matchedZLoc.lng;
      }
    }
    if (vLat === null || vLng === null) {
      vLat = v.location?.lat || v.address?.lat || null;
      vLng = v.location?.lng || v.address?.lng || null;
    }
    return { lat: vLat, lng: vLng };
  };

  const coords = resolveCoordinatesForZone(vendor, ZONE_A_ID);
  assert.strictEqual(coords.lat, 22.7196);
  assert.strictEqual(coords.lng, 75.8577);
});