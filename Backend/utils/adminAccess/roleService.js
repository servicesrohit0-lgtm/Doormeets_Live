const Admin = require('../../models/Admin');
const Role = require('../../models/Role');
const { PERMISSION_KEYS } = require('../constants');
const { PAGES, PAGE_BY_ID, ACTION_IDS } = require('./catalog');

/**
 * Turns whatever the role editor sent into clean permissions: only real, non-Super-only pages and
 * only actions that page really has. Any right on a page implies View on it (a page you cannot open
 * cannot be edited).
 */
const sanitizePermissions = (input) => {
  const byPage = new Map();
  const list = Array.isArray(input) ? input : Object.entries(input || {}).map(([page, actions]) => ({ page, actions }));
  list.forEach((entry) => {
    const page = PAGE_BY_ID.get(entry && entry.page);
    if (!page || page.superOnly) return;
    const wanted = (Array.isArray(entry.actions) ? entry.actions : []).filter((a) => ACTION_IDS.includes(a) && page.actions.includes(a));
    if (!wanted.length) return;
    if (page.actions.includes('view') && !wanted.includes('view')) wanted.push('view');
    const set = byPage.get(page.id) || new Set();
    wanted.forEach((a) => set.add(a));
    byPage.set(page.id, set);
  });
  // keep catalog order so saved roles read the same way every time
  return PAGES.filter((p) => byPage.has(p.id)).map((p) => ({ page: p.id, actions: p.actions.filter((a) => byPage.get(p.id).has(a)) }));
};

/** { pageId: [actions] } for an active role; an inactive role grants nothing. */
const pagesOf = (role) => {
  const out = {};
  if (!role || role.isActive === false) return out;
  (role.permissions || []).forEach((p) => { if (p.actions && p.actions.length) out[p.page] = [...p.actions]; });
  return out;
};

const can = (role, pageId, action) => !!pagesOf(role)[pageId]?.includes(action);

/** The old permission keys (sidebar, SuperAdminRoute, hasPermission middleware) that this role implies. */
const legacyKeysFor = (role) => {
  const keys = new Set();
  Object.keys(pagesOf(role)).forEach((id) => (PAGE_BY_ID.get(id)?.legacyKeys || []).forEach((k) => keys.add(k)));
  return PERMISSION_KEYS.filter((k) => keys.has(k));
};

/**
 * Copies a role onto an admin document (not saved). The page-level API guard is the real check for role
 * admins, so the old coarse switches are opened up and only the derived keys/zone rule matter.
 */
const applyRoleToAdmin = (admin, role) => {
  const keys = new Set(legacyKeysFor(role));
  admin.roleId = role._id;
  admin.role = 'ZONE_ADMIN';
  admin.permissions = PERMISSION_KEYS.map((key) => ({ key, enabled: keys.has(key) }));
  admin.zoneAccessMode = 'FULL';
  admin.canEdit = true;
  admin.canDelete = true;
  admin.canApproveVendors = can(role, 'vendors_all', 'approve');
  admin.canApproveWorkers = can(role, 'workers_all', 'approve') || can(role, 'workers_all', 'edit');
  admin.zoneScopeMode = role.zoneScope || 'assigned';
  // Zones come from the role. Data scope = these zones only, so the old per-admin extras are cleared.
  const roleZones = admin.zoneScopeMode === 'assigned' ? (role.zones || []) : [];
  const zones = roleZones.map((z) => z._id || z);
  admin.assignedZones = zones;
  admin.zoneId = zones[0] || null;
  admin.zoneName = (roleZones[0] && roleZones[0].name) || '';
  admin.assignedVendors = [];
  admin.assignedCities = [];
  admin.cityId = null;
  admin.cityName = '';
  admin.approvalControlEnabled = role.approvalControlEnabled === true;
  admin.bookingControlEnabled = false; // no longer used by booking flow; not part of a role
  return admin;
};

/** Re-applies a role to every admin that has it (after the role is edited / activated / deactivated). */
const syncAdminsForRole = async (role) => {
  const full = (await Role.findById(role._id).populate('zones', 'name')) || role;
  const admins = await Admin.find({ roleId: role._id });
  for (const admin of admins) {
    applyRoleToAdmin(admin, full);
    await admin.save();
  }
  require('./guard').invalidateRoleCache(role._id);
  return admins.length;
};

/** What the admin app needs to draw itself for this admin. */
const accessForAdmin = async (admin) => {
  const role = String(admin.role || '').toUpperCase() === 'SUPER_ADMIN'
    ? null
    : (admin.roleId ? await Role.findById(admin.roleId).select('name code isActive zoneScope permissions').lean() : null);
  return {
    isSuperAdmin: String(admin.role || '').toUpperCase() === 'SUPER_ADMIN',
    roleId: role ? String(role._id) : null,
    roleName: role ? role.name : null,
    roleActive: role ? role.isActive !== false : null,
    zoneScope: role ? role.zoneScope : null,
    pages: role ? pagesOf(role) : null,
    // For the admin app to know which page a URL belongs to and where it sits in the sidebar.
    catalog: role ? PAGES.map(({ id, parent, child, routes, superOnly }) => ({ id, parent, child, routes, superOnly: !!superOnly })) : null
  };
};

module.exports = { sanitizePermissions, pagesOf, can, legacyKeysFor, applyRoleToAdmin, syncAdminsForRole, accessForAdmin };
