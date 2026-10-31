const mongoose = require('mongoose');
const Role = require('../../models/Role');
const Admin = require('../../models/Admin');
const Zone = require('../../models/Zone');
const { ACTIONS, PAGES } = require('../../utils/adminAccess/catalog');
const { sanitizePermissions, syncAdminsForRole } = require('../../utils/adminAccess/roleService');
const { TYPES: APPROVAL_TYPES, TYPE_IDS, WALLET_KINDS } = require('../../utils/adminAccess/approvalRules');

/**
 * Roles & Permissions (Super Admin only — mounted behind isSuperAdmin).
 */

const ROLE_TYPES = ['Internal Staff', 'Zone Admin', 'Zone Support', 'Finance Admin', 'Operations Manager', 'Content Manager', 'Analytics Viewer', 'Shop Owner Support', 'Vendor Support'];
const ZONE_SCOPES = ['all', 'assigned', 'none'];

const toCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
const adminName = async (id) => (await Admin.findById(id).select('name').lean())?.name || '';
const countRights = (permissions) => (permissions || []).reduce((n, p) => n + (p.actions || []).length, 0);

// Presets are built from the catalog so they only ever contain real page/action pairs.
const PRESETS = {
  view: (p) => p.actions.filter((a) => a === 'view'),
  operations: (p) => p.actions.filter((a) => ['view', 'create', 'edit', 'assign'].includes(a)),
  manager: (p) => p.actions.filter((a) => ['view', 'create', 'edit', 'assign', 'approve', 'export', 'suspend'].includes(a))
};
// Money and system pages are never part of a preset: they must be ticked by hand, so a role built from a
// preset cannot open credits, payments, wallets, commission, plans or settings by accident.
const SENSITIVE_GROUPS = ['Financial Management', 'System Management'];
const SENSITIVE_PAGES = ['commission', 'plans', 'vendors_wallets', 'vendors_incentives', 'workers_payments', 'vendor_subscriptions', 'level_settings', 'home_loyalty', 'promos', 'vouchers', 'notifications', 'users_referrals', 'shop_referrals', 'settings', 'deleted_accounts'];
const isSensitive = (p) => SENSITIVE_GROUPS.includes(p.group) || SENSITIVE_PAGES.includes(p.id);
const presetPermissions = (id) => (PRESETS[id] ? PAGES.filter((p) => !p.superOnly && !isSensitive(p)).map((p) => ({ page: p.id, actions: PRESETS[id](p) })).filter((x) => x.actions.length) : []);

const readBody = (body, existing) => {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name;
  const code = body.code !== undefined ? toCode(body.code) : existing?.code || toCode(name);
  return {
    name,
    code,
    description: body.description !== undefined ? String(body.description).slice(0, 500) : existing?.description || '',
    type: body.type !== undefined ? String(body.type).slice(0, 60) : existing?.type || 'Internal Staff',
    isActive: body.isActive !== undefined ? body.isActive !== false : (existing ? existing.isActive : true),
    zoneScope: body.zoneScope !== undefined ? body.zoneScope : existing?.zoneScope || 'assigned',
    zones: body.zones !== undefined
      ? [...new Set((Array.isArray(body.zones) ? body.zones : []).map((z) => String(z && z._id ? z._id : z)))]
      : (existing?.zones || []).map((z) => String(z._id || z)),
    approvalControlEnabled: body.approvalControlEnabled !== undefined ? body.approvalControlEnabled === true : !!existing?.approvalControlEnabled,
    // Phase 2: maker-checker
    approvalEnabled: body.approvalEnabled !== undefined ? body.approvalEnabled === true : !!existing?.approvalEnabled,
    financialLimit: body.financialLimit !== undefined ? Math.max(0, Math.round(Number(body.financialLimit) || 0)) : (existing?.financialLimit || 0),
    walletLimitPeriod: ['overall', 'day', 'month'].includes(body.walletLimitPeriod) ? body.walletLimitPeriod : (existing?.walletLimitPeriod || 'overall'),
    approvalActions: body.approvalActions !== undefined
      ? [...new Set((Array.isArray(body.approvalActions) ? body.approvalActions : []).filter((a) => TYPE_IDS.includes(a)))]
      : (existing?.approvalActions || []),
    approverRoleId: body.approverRoleId !== undefined ? (body.approverRoleId || null) : (existing?.approverRoleId || null),
    preset: body.preset !== undefined ? String(body.preset) : existing?.preset || 'custom',
    isTemplate: body.isTemplate !== undefined ? !!body.isTemplate : !!existing?.isTemplate,
    permissions: body.permissions !== undefined ? sanitizePermissions(body.permissions) : existing?.permissions || []
  };
};

const validate = async (data, id) => {
  if (!data.name) return 'Role name is required.';
  if (!data.code) return 'Role code is required.';
  if (!ZONE_SCOPES.includes(data.zoneScope)) return 'Choose a valid zone access.';
  if (!data.approvalEnabled) { data.approvalActions = []; data.approverRoleId = null; }
  if (data.approvalEnabled && !data.approvalActions.length) return 'Tick at least one kind of action that needs approval.';
  if (data.approverRoleId) {
    if (!mongoose.isValidObjectId(data.approverRoleId)) return 'Choose a valid approver role.';
    const approver = await Role.findById(data.approverRoleId).select('_id isActive').lean();
    if (!approver) return 'The approver role no longer exists.';
  }
  // only "Assigned zones" keeps a zone list; it must name at least one real zone
  if (data.zoneScope !== 'assigned') data.zones = [];
  if (data.zoneScope === 'assigned') {
    if (!data.zones.length) return 'Pick at least one zone for this role.';
    if (data.zones.some((z) => !mongoose.isValidObjectId(z))) return 'Choose valid zones.';
    const found = await Zone.countDocuments({ _id: { $in: data.zones } });
    if (found !== data.zones.length) return 'One of the chosen zones no longer exists. Refresh and pick again.';
  }
  const dup = await Role.findOne({ code: data.code, ...(id ? { _id: { $ne: id } } : {}) }).select('_id').lean();
  if (dup) return 'This role code is already used. Choose a different code.';
  return null;
};

// GET /api/admin/roles/catalog — what the role editor draws
exports.getCatalog = async (req, res) => {
  const zones = await Zone.find().select('name isActive').sort({ name: 1 }).lean();
  res.json({
    success: true,
    data: {
      zones: zones.map((z) => ({ _id: z._id, name: z.name, isActive: z.isActive !== false })),
      approvalTypes: APPROVAL_TYPES,
      walletKinds: WALLET_KINDS,
      actions: ACTIONS,
      pages: PAGES.filter((p) => !p.superOnly).map(({ id, group, parent, child, actions, hints }) => ({ id, group, parent, child, actions, ...(hints ? { hints } : {}) })),
      roleTypes: ROLE_TYPES,
      presets: [
        { id: 'view', name: 'View Only', desc: 'Open the operational pages, change nothing. Money and system pages are not included', permissions: presetPermissions('view') },
        { id: 'operations', name: 'Operations', desc: 'View, create, edit and assign (no money / system pages)', permissions: presetPermissions('operations') },
        { id: 'manager', name: 'Manager', desc: 'Operations plus approve, export and suspend (no money / system pages)', permissions: presetPermissions('manager') },
        { id: 'custom', name: 'Custom', desc: 'Pick every right yourself', permissions: [] }
      ]
    }
  });
};

// GET /api/admin/roles
exports.listRoles = async (req, res) => {
  try {
    const roles = await Role.find().populate('zones', 'name').populate('approverRoleId', 'name').sort({ createdAt: -1 }).lean();
    const counts = await Admin.aggregate([{ $match: { roleId: { $ne: null } } }, { $group: { _id: '$roleId', n: { $sum: 1 } } }]);
    const byRole = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json({
      success: true,
      data: roles.map((r) => ({ ...r, history: undefined, rights: countRights(r.permissions), adminCount: byRole.get(String(r._id)) || 0 }))
    });
  } catch (error) {
    console.error('List roles error:', error);
    res.status(500).json({ success: false, message: 'Failed to load roles' });
  }
};

// GET /api/admin/roles/:id
exports.getRole = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Role not found' });
    const role = await Role.findById(req.params.id).populate('zones', 'name').lean();
    if (!role) return res.status(404).json({ success: false, message: 'Role not found' });
    const admins = await Admin.find({ roleId: role._id }).select('name email isActive').lean();
    res.json({ success: true, data: { ...role, history: (role.history || []).slice(-30).reverse(), admins } });
  } catch (error) {
    console.error('Get role error:', error);
    res.status(500).json({ success: false, message: 'Failed to load role' });
  }
};

// POST /api/admin/roles
exports.createRole = async (req, res) => {
  try {
    const data = readBody(req.body || {});
    const problem = await validate(data);
    if (problem) return res.status(400).json({ success: false, message: problem });
    const role = await Role.create({
      ...data,
      createdBy: req.user.id,
      history: [{ by: req.user.id, byName: await adminName(req.user.id), change: `Created with ${countRights(data.permissions)} rights` }]
    });
    res.status(201).json({ success: true, message: 'Role created', data: role });
  } catch (error) {
    console.error('Create role error:', error);
    res.status(500).json({ success: false, message: 'Failed to create role' });
  }
};

// PUT /api/admin/roles/:id
exports.updateRole = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Role not found' });
    const role = await Role.findById(req.params.id);
    if (!role) return res.status(404).json({ success: false, message: 'Role not found' });
    const data = readBody(req.body || {}, role);
    const problem = await validate(data, role._id);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const changes = [];
    if (data.name !== role.name) changes.push(`name "${role.name}" → "${data.name}"`);
    if (data.zoneScope !== role.zoneScope) changes.push(`zone access ${role.zoneScope} → ${data.zoneScope}`);
    const oldZones = (role.zones || []).map(String).sort().join(',');
    if (data.zones.slice().sort().join(',') !== oldZones) {
      const names = (await Zone.find({ _id: { $in: data.zones } }).select('name').lean()).map((z) => z.name);
      changes.push(`zones → ${names.length ? names.join(', ') : 'none'}`);
    }
    if (data.isActive !== role.isActive) changes.push(data.isActive ? 'activated' : 'deactivated');
    if (data.approvalControlEnabled !== !!role.approvalControlEnabled) changes.push(`approval control ${data.approvalControlEnabled ? 'ON' : 'OFF'}`);
    if (data.approvalEnabled !== !!role.approvalEnabled) changes.push(`maker-checker ${data.approvalEnabled ? 'ON' : 'OFF'}`);
    if (data.financialLimit !== (role.financialLimit || 0)) changes.push(`limit ₹${role.financialLimit || 0} → ₹${data.financialLimit}`);
    if (data.walletLimitPeriod !== (role.walletLimitPeriod || 'overall')) changes.push(`wallet limit ${role.walletLimitPeriod || 'overall'} → ${data.walletLimitPeriod}`);
    if ([...data.approvalActions].sort().join() !== [...(role.approvalActions || [])].sort().join()) changes.push(`needs approval: ${data.approvalActions.join(', ') || 'nothing'}`);
    if (String(data.approverRoleId || '') !== String(role.approverRoleId || '')) {
      const ap = data.approverRoleId ? await Role.findById(data.approverRoleId).select('name').lean() : null;
      changes.push(`approver → ${ap ? ap.name : 'Super Admin'}`);
    }
    const before = countRights(role.permissions);
    const after = countRights(data.permissions);
    if (JSON.stringify(role.permissions.map((p) => [p.page, p.actions])) !== JSON.stringify(data.permissions.map((p) => [p.page, p.actions]))) {
      changes.push(`rights ${before} → ${after}`);
    }

    Object.assign(role, data);
    if (changes.length) role.history.push({ by: req.user.id, byName: await adminName(req.user.id), change: changes.join(', ') });
    await role.save();
    const synced = await syncAdminsForRole(role);
    res.json({ success: true, message: `Role saved${synced ? ` and applied to ${synced} admin(s)` : ''}`, data: role });
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ success: false, message: 'Failed to save role' });
  }
};

// PATCH /api/admin/roles/:id/status
exports.toggleRoleStatus = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Role not found' });
    const role = await Role.findById(req.params.id);
    if (!role) return res.status(404).json({ success: false, message: 'Role not found' });
    role.isActive = !role.isActive;
    role.history.push({ by: req.user.id, byName: await adminName(req.user.id), change: role.isActive ? 'activated' : 'deactivated' });
    await role.save();
    const synced = await syncAdminsForRole(role);
    res.json({ success: true, message: `Role ${role.isActive ? 'activated' : 'deactivated'}${synced ? ` for ${synced} admin(s)` : ''}`, data: role });
  } catch (error) {
    console.error('Toggle role error:', error);
    res.status(500).json({ success: false, message: 'Failed to change role status' });
  }
};

// POST /api/admin/roles/:id/duplicate
exports.duplicateRole = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Role not found' });
    const src = await Role.findById(req.params.id).lean();
    if (!src) return res.status(404).json({ success: false, message: 'Role not found' });
    let code = toCode(`${src.code}_COPY`);
    for (let i = 2; await Role.exists({ code }); i += 1) code = toCode(`${src.code}_COPY_${i}`);
    const role = await Role.create({
      name: `${src.name} Copy`.slice(0, 80),
      code,
      description: src.description,
      type: src.type,
      isActive: false,
      zoneScope: src.zoneScope,
      zones: src.zones || [],
      approvalControlEnabled: !!src.approvalControlEnabled,
      approvalEnabled: !!src.approvalEnabled,
      financialLimit: src.financialLimit || 0,
      walletLimitPeriod: src.walletLimitPeriod || 'overall',
      approvalActions: src.approvalActions || [],
      approverRoleId: src.approverRoleId || null,
      preset: 'custom',
      isTemplate: src.isTemplate,
      permissions: sanitizePermissions(src.permissions),
      createdBy: req.user.id,
      history: [{ by: req.user.id, byName: await adminName(req.user.id), change: `Copied from ${src.name}` }]
    });
    res.status(201).json({ success: true, message: 'Role copied (inactive until you save it as active)', data: role });
  } catch (error) {
    console.error('Duplicate role error:', error);
    res.status(500).json({ success: false, message: 'Failed to copy role' });
  }
};

// DELETE /api/admin/roles/:id — only when no admin uses it
exports.deleteRole = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Role not found' });
    const inUse = await Admin.countDocuments({ roleId: req.params.id });
    if (inUse) return res.status(400).json({ success: false, message: `${inUse} admin(s) still have this role. Give them another role first.` });
    const approverFor = await Role.find({ approverRoleId: req.params.id }).select('name').lean();
    if (approverFor.length) return res.status(400).json({ success: false, message: `This role approves requests for: ${approverFor.map((r) => r.name).join(', ')}. Choose another approver there first.` });
    const waiting = await require('../../models/ApprovalRequest').countDocuments({ approverRoleId: req.params.id, status: 'pending' });
    if (waiting) return res.status(400).json({ success: false, message: `${waiting} approval request(s) are waiting for this role. Decide them first.` });
    const role = await Role.findByIdAndDelete(req.params.id);
    if (!role) return res.status(404).json({ success: false, message: 'Role not found' });
    require('../../utils/adminAccess/guard').invalidateRoleCache(role._id);
    res.json({ success: true, message: 'Role deleted' });
  } catch (error) {
    console.error('Delete role error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete role' });
  }
};
