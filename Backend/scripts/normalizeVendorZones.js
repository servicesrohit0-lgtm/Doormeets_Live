/**
 * One-time repair: pull every vendor's legacy `zoneId` back inside their admin `zoneIds`
 * assignment.
 *
 * Why this exists
 * ---------------
 * `zoneIds` is what an admin sets in Edit Vendor Settings — the zones a vendor may serve.
 * `zoneId` is the older single field, and the vendor's own address screen used to overwrite it
 * with whatever zone their GPS fell in. A vendor assigned only Indore whose address sat in
 * Dewas ended up with zoneId = Dewas, and kept receiving Dewas bookings after the admin had
 * removed that zone.
 *
 * Vendor.pre('save') now keeps the two consistent going forward. This script fixes rows that
 * were already written before that hook existed.
 *
 * Vendors with no assignment (empty zoneIds) are left untouched — their address-derived zone
 * is still the only zone information they have.
 *
 * Usage
 * -----
 *   node scripts/normalizeVendorZones.js            # dry run, reports what WOULD change
 *   node scripts/normalizeVendorZones.js --apply    # actually writes the fix
 */

const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const APPLY = process.argv.includes('--apply');

(async () => {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set. Aborting.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected. Mode: ${APPLY ? 'APPLY (will write)' : 'DRY RUN (no writes)'}\n`);

  const Vendor = require('../models/Vendor');
  const Zone = require('../models/Zone');

  const zones = await Zone.find().select('name').lean();
  const zoneName = new Map(zones.map(z => [String(z._id), z.name]));
  const nameOf = (id) => (id ? (zoneName.get(String(id)) || String(id)) : 'none');

  // Only vendors that actually have an admin assignment can be out of sync.
  const vendors = await Vendor.find({ zoneIds: { $exists: true, $ne: [] } })
    .select('name businessName phone zoneId zoneIds')
    .lean();

  const drifted = vendors.filter(v => {
    const assigned = (v.zoneIds || []).map(String);
    return !v.zoneId || !assigned.includes(String(v.zoneId));
  });

  console.log(`Vendors with an admin assignment : ${vendors.length}`);
  console.log(`Out of sync (zoneId not assigned): ${drifted.length}\n`);

  if (drifted.length === 0) {
    console.log('Nothing to repair.');
    await mongoose.disconnect();
    return;
  }

  for (const v of drifted) {
    const label = v.businessName || v.name || v.phone || v._id;
    const target = v.zoneIds[0];
    console.log(
      `  ${String(label).padEnd(28)} zoneId ${nameOf(v.zoneId)} -> ${nameOf(target)} ` +
      `(assigned: ${(v.zoneIds || []).map(nameOf).join(', ')})`
    );

    if (APPLY) {
      await Vendor.updateOne({ _id: v._id }, { $set: { zoneId: target } });
    }
  }

  console.log(
    APPLY
      ? `\nRepaired ${drifted.length} vendor(s).`
      : `\nDry run only — no changes written. Re-run with --apply to fix these ${drifted.length} vendor(s).`
  );

  await mongoose.disconnect();
})().catch(async (err) => {
  console.error('normalizeVendorZones failed:', err);
  try { await mongoose.disconnect(); } catch { /* already closed */ }
  process.exit(1);
});
