// Zone-wise "Coming Soon": a category can stay Active for the zones it is served in and be
// "coming soon" only for the zones listed in Category.comingSoonZoneIds. Category.status
// 'coming_soon' (global) keeps working as before and means coming soon everywhere.
const same = (a, b) => String(a) === String(b);

const inList = (list, zoneId) => !!zoneId && Array.isArray(list) && list.some((z) => same(z, zoneId));

// Is this category coming soon for a customer in `zoneId`?
const isComingSoonInZone = (cat, zoneId) => !!cat && (cat.status === 'coming_soon' || inList(cat.comingSoonZoneIds, zoneId));

// Is the coming soon ONLY because of the zone list (category itself is active)?
const isZoneOnlyComingSoon = (cat, zoneId) => !!cat && cat.status === 'active' && inList(cat.comingSoonZoneIds, zoneId);

// The status the customer app should see for this zone.
const statusForZone = (cat, zoneId) => (isZoneOnlyComingSoon(cat, zoneId) ? 'coming_soon' : (cat.status || 'active'));

// Mongo condition: categories that belong in a zone's listing — zoned there, global, or coming soon there.
const zoneVisibilityOr = (zoneId) => [
  { zoneIds: zoneId },
  { zoneIds: { $exists: false } },
  { zoneIds: { $size: 0 } },
  { comingSoonZoneIds: zoneId }
];

module.exports = { isComingSoonInZone, isZoneOnlyComingSoon, statusForZone, zoneVisibilityOr, inList };
