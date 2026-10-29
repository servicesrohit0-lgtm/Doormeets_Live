/**
 * Gives every existing non-Super admin a Role that matches the access they have today.
 *
 *   node scripts/migrateAdminsToRoles.js           dry run: prints what it would do, changes nothing
 *   node scripts/migrateAdminsToRoles.js --apply   creates the roles and assigns them
 *
 * Run --apply only AFTER the new backend (Roles & Permissions) is deployed: the old backend does not
 * understand roles, and the role sync opens up the old coarse switches (canEdit/canDelete) that the
 * new page-level guard replaces.
 *
 * Mapping
 *   pages : a page is granted when the admin's old permission keys showed it in the sidebar
 *   rights: zoneAccessMode VIEW -> view only, EDIT -> everything but delete, DELETE -> view + delete,
 *           FULL -> every right the page has
 *   zones : the admin's zones (zoneId + assignedZones) become the role's zones (zone access = "assigned").
 *           Vendors picked one by one on the admin are dropped (a role works on whole zones); the dry
 *           run lists how many of them are outside those zones, so nothing is lost by surprise.
 * Admins that already have a role are skipped, so running it twice is safe.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const Role = require('../models/Role');
const Vendor = require('../models/Vendor');
const { PAGES } = require('../utils/adminAccess/catalog');
const { sanitizePermissions, applyRoleToAdmin } = require('../utils/adminAccess/roleService');

const APPLY = process.argv.includes('--apply');

const pageVisible = (page, on) => {
  const k = page.legacyKeys || [];
  if (!k.length) return false;
  if (page.id === 'payments_reports') return (on(k[0]) && on(k[1])) || (on(k[2]) && on(k[3]));
  if (page.id === 'vendors_police') return (on(k[0]) && on(k[1])) || on(k[2]);
  if (page.child && k.length >= 2) return on(k[0]) && on(k[1]);
  return k.some(on);
};

const rightsFor = (page, mode) => {
  if (mode === 'VIEW') return page.actions.filter((a) => a === 'view');
  if (mode === 'EDIT') return page.actions.filter((a) => a !== 'delete');
  if (mode === 'DELETE') return page.actions.filter((a) => a === 'view' || a === 'delete');
  return [...page.actions];
};

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const admins = await Admin.find({ roleId: null, role: { $nin: ['SUPER_ADMIN', 'super_admin'] } });
  console.log(`${APPLY ? 'APPLYING' : 'DRY RUN'} — admins without a role: ${admins.length}`);

  for (const admin of admins) {
    const enabled = new Set((admin.permissions || []).filter((p) => p.enabled).map((p) => p.key));
    const on = (key) => enabled.has(key);
    const mode = admin.zoneAccessMode || 'FULL';
    const permissions = sanitizePermissions(
      PAGES.filter((p) => !p.superOnly && pageVisible(p, on)).map((p) => ({ page: p.id, actions: rightsFor(p, mode) }))
    );
    const base = String(admin.name || admin.email || 'Admin').replace(/[^A-Za-z0-9]+/g, '_').toUpperCase().slice(0, 28);
    let code = `MIGRATED_${base}`.slice(0, 40);
    for (let i = 2; await Role.exists({ code }); i += 1) code = `MIGRATED_${base}_${i}`.slice(0, 40);

    const rights = permissions.reduce((n, p) => n + p.actions.length, 0);
    const zones = [...new Set([admin.zoneId, ...(admin.assignedZones || [])].filter(Boolean).map(String))];
    const extraVendors = (admin.assignedVendors || []).length
      ? await Vendor.countDocuments({ _id: { $in: admin.assignedVendors }, zoneId: { $nin: zones }, zoneIds: { $nin: zones } })
      : 0;
    console.log(`- ${admin.name} <${admin.email}>  mode=${mode}  zones=${zones.length}  pages=${permissions.length}  rights=${rights}  -> role ${code}`
      + (extraVendors ? `  NOTE: ${extraVendors} picked vendor(s) have no zone in this list and may no longer be visible` : ''));
    if (!zones.length) { console.log('    skipped: no zones — give this admin a role by hand'); continue; }
    if (!APPLY) continue;

    const role = await Role.create({
      name: `${admin.name || admin.email} (existing access)`.slice(0, 80),
      code,
      description: `Created from ${admin.name || admin.email}'s access before Roles & Permissions (mode ${mode}).`,
      type: 'Zone Admin',
      isActive: true,
      zoneScope: 'assigned',
      zones,
      approvalControlEnabled: admin.approvalControlEnabled === true,
      permissions,
      history: [{ change: `Migrated from old permissions (mode ${mode})` }]
    });
    await role.populate('zones', 'name');
    applyRoleToAdmin(admin, role);
    await admin.save();
  }
  console.log(APPLY ? 'Done.' : 'Nothing was changed. Re-run with --apply after deploying the new backend.');
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => { console.error('Migration failed:', e); process.exit(1); });
