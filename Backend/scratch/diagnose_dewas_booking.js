/**
 * Read-only diagnostic: why isn't a Dewas booking reaching an online, Dewas-located vendor?
 * Checks every point of failure in the zone-matching chain:
 *   1. Does a "Dewas" zone even exist / is it active / what does its polygon look like?
 *   2. For the most recent Dewas-ish booking(s): what zoneId did it actually resolve to at
 *      creation time, and does that match Dewas today?
 *   3. For every vendor whose live location/address falls inside the Dewas polygon: is their
 *      assigned zoneId/zoneIds actually set to Dewas? (This is the #1 suspect — "vendor is
 *      live and located in Dewas" says nothing about what zone they're ASSIGNED to in the DB;
 *      those are two separate fields.)
 *   4. For vendors correctly assigned to Dewas: do they pass the other hard filters
 *      (approvalStatus/isActive/isOnline/availability, category match)?
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const Zone = require('../models/Zone');
  const Booking = require('../models/Booking');
  const Vendor = require('../models/Vendor');
  const Category = require('../models/Category');

  // ── 1. The zone itself ──────────────────────────────────────────────
  const dewasZone = await Zone.findOne({ name: /dewas/i }).lean();
  if (!dewasZone) {
    console.log('❌ No zone named "Dewas" exists at all. Every Dewas booking will fail zone resolution and go to pending_admin.');
    process.exit(0);
  }
  console.log('=== DEWAS ZONE ===');
  console.log(`_id: ${dewasZone._id}  isActive: ${dewasZone.isActive}`);
  const ring = dewasZone.coordinates?.coordinates?.[0] || [];
  console.log(`Polygon points: ${ring.length}`);

  const isPointInPolygon = (point, polygonRing) => {
    const x = point[0], y = point[1];
    let inside = false;
    for (let i = 0, j = polygonRing.length - 1; i < polygonRing.length; j = i++) {
      const xi = polygonRing[i][0], yi = polygonRing[i][1];
      const xj = polygonRing[j][0], yj = polygonRing[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  // ── 2. Recent Dewas-ish bookings ────────────────────────────────────
  console.log('\n=== RECENT BOOKINGS (address.city ~ dewas OR zoneId = Dewas) ===');
  const recentBookings = await Booking.find({
    $or: [
      { 'address.city': /dewas/i },
      { zoneId: dewasZone._id }
    ]
  }).sort({ createdAt: -1 }).limit(5).populate('categoryId', 'title').lean();

  if (recentBookings.length === 0) {
    console.log('No bookings found matching Dewas by city name or zoneId. Check the actual address entered.');
  }

  for (const b of recentBookings) {
    console.log(`\n--- Booking ${b.bookingNumber} (${b._id}) ---`);
    console.log(`status: ${b.status}  createdAt: ${b.createdAt}`);
    console.log(`stored zoneId: ${b.zoneId || 'NULL'}  (Dewas is ${dewasZone._id})`);
    console.log(`category: ${b.categoryId?.title || b.serviceCategory || 'unknown'} (${b.categoryId?._id || b.categoryId})`);
    console.log(`address: city=${b.address?.city}, lat=${b.address?.lat}, lng=${b.address?.lng}`);
    console.log(`vendorId: ${b.vendorId || 'NULL'}  notifiedVendors: ${(b.notifiedVendors || []).length}  potentialVendors: ${(b.potentialVendors || []).length}`);

    if (typeof b.address?.lat === 'number' && typeof b.address?.lng === 'number') {
      const nowInDewas = isPointInPolygon([b.address.lng, b.address.lat], ring);
      console.log(`Re-checked NOW against Dewas polygon: ${nowInDewas ? '✅ inside' : '❌ OUTSIDE'}`);
      if (!nowInDewas && b.zoneId?.toString() !== dewasZone._id.toString()) {
        console.log('  → This booking\'s coordinates do not actually fall inside the Dewas polygon. Likely cause: the address pin was dropped slightly outside the drawn zone boundary.');
      }
    } else {
      console.log('⚠️  No lat/lng stored on this booking — zone could never have been resolved for it.');
    }
  }

  // ── 3. Vendors physically located in Dewas ──────────────────────────
  console.log('\n\n=== VENDORS WHOSE LIVE LOCATION FALLS INSIDE THE DEWAS POLYGON ===');
  const allVendors = await Vendor.find({ isDeleted: { $ne: true } })
    .select('name businessName phone approvalStatus isActive isOnline availability workStatus categories service zoneId zoneIds address location geoLocation')
    .lean();

  const vendorPoint = (v) => {
    const lat = v.location?.lat ?? v.address?.lat ?? (v.geoLocation?.coordinates ? v.geoLocation.coordinates[1] : null);
    const lng = v.location?.lng ?? v.address?.lng ?? (v.geoLocation?.coordinates ? v.geoLocation.coordinates[0] : null);
    return (typeof lat === 'number' && typeof lng === 'number') ? [lng, lat] : null;
  };

  const vendorsInDewasByLocation = allVendors.filter(v => {
    const pt = vendorPoint(v);
    return pt && isPointInPolygon(pt, ring);
  });

  if (vendorsInDewasByLocation.length === 0) {
    console.log('No vendor\'s stored location currently falls inside the Dewas polygon (check the vendor\'s address/geoLocation fields are actually populated).');
  }

  for (const v of vendorsInDewasByLocation) {
    const assignedZoneIds = new Set([
      ...(v.zoneId ? [v.zoneId.toString()] : []),
      ...((v.zoneIds || []).map(z => z.toString()))
    ]);
    const assignedToDewas = assignedZoneIds.has(dewasZone._id.toString());

    console.log(`\n--- ${v.businessName || v.name} (${v.phone}) ---`);
    console.log(`Located in Dewas by coordinates: ✅`);
    console.log(`Assigned zoneId: ${v.zoneId || 'NULL'}  zoneIds: [${(v.zoneIds || []).join(', ')}]`);
    console.log(`Assigned to Dewas zone in DB: ${assignedToDewas ? '✅ YES' : '❌ NO — THIS IS LIKELY THE BUG'}`);
    console.log(`approvalStatus: ${v.approvalStatus}  isActive: ${v.isActive}  isOnline: ${v.isOnline}  availability: ${v.availability}  workStatus: ${v.workStatus}`);
    console.log(`categories: [${(v.categories || []).join(', ')}]`);
    console.log(`service: [${(v.service || []).join(', ')}]`);

    if (!assignedToDewas) {
      console.log(`  → Vendor is physically in Dewas but their Vendor.zoneId/zoneIds field does not include Dewas zone (${dewasZone._id}). findNearbyVendors() matches on the ASSIGNED zone field, not live GPS — so this vendor will never receive a Dewas booking until an admin assigns them to the Dewas zone.`);
    }
    if (v.approvalStatus !== 'APPROVED') console.log(`  → approvalStatus is "${v.approvalStatus}", not APPROVED — excluded by _buildVendorQuery.`);
    if (!v.isActive) console.log('  → isActive is false — excluded.');
    if (!v.isOnline) console.log('  → isOnline is false — excluded.');
    if (v.availability !== 'AVAILABLE') console.log(`  → availability is "${v.availability}", not AVAILABLE — excluded.`);
  }

  // ── 4. Vendors assigned to Dewas zone (regardless of live location) ──
  console.log('\n\n=== VENDORS ASSIGNED TO DEWAS ZONE (zoneId/zoneIds) ===');
  const vendorsAssignedToDewas = allVendors.filter(v => {
    const assignedZoneIds = new Set([
      ...(v.zoneId ? [v.zoneId.toString()] : []),
      ...((v.zoneIds || []).map(z => z.toString()))
    ]);
    return assignedZoneIds.has(dewasZone._id.toString());
  });

  if (vendorsAssignedToDewas.length === 0) {
    console.log('❌ ZERO vendors have zoneId/zoneIds pointing at Dewas. No vendor can ever match a Dewas booking until at least one vendor is assigned to this zone (Admin > Vendors > Assigned Operating Zones).');
  } else {
    for (const v of vendorsAssignedToDewas) {
      console.log(`- ${v.businessName || v.name} (${v.phone}) — approvalStatus=${v.approvalStatus} isActive=${v.isActive} isOnline=${v.isOnline} availability=${v.availability} categories=[${(v.categories || []).join(', ')}]`);
    }
  }

  process.exit(0);
}

run().catch(err => {
  console.error('Diagnostic script error:', err);
  process.exit(1);
});
