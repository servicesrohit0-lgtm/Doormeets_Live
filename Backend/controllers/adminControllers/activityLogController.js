const mongoose = require('mongoose');
const Admin = require('../../models/Admin');
const AdminActivity = require('../../models/AdminActivity');
const AdminLoginEvent = require('../../models/AdminLoginEvent');
const { adminInfo, clientIp } = require('../../utils/adminAccess/activityLog');
const { PAGES } = require('../../utils/adminAccess/catalog');

/**
 * Activity Logs & Login History (Roles & Permissions, Phase 2).
 * Super Admin sees everything. A role admin given the "Activity Logs" page sees the other role admins
 * of their zones (all zones if the role covers all zones), never the Super Admins' entries.
 * Admins without a role (older permissions) cannot open it.
 */
const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const viewerScope = async (req) => {
  const me = await Admin.findById(req.user.id || req.user._id).select('role roleId zoneScopeMode assignedZones').lean();
  if (!me) return null;
  if (String(me.role || '').toUpperCase() === 'SUPER_ADMIN') return {};
  if (!me.roleId) return null;
  if (me.zoneScopeMode === 'all') return { isSuperAdmin: { $ne: true } };
  if (me.zoneScopeMode === 'none') return { adminId: me._id };
  return { isSuperAdmin: { $ne: true }, $or: [{ zoneIds: { $in: me.assignedZones || [] } }, { adminId: me._id }] };
};

const dateRange = (q) => {
  const r = {};
  if (q.from) { const d = new Date(q.from); if (!Number.isNaN(d.getTime())) r.$gte = d; }
  if (q.to) { const d = new Date(q.to); if (!Number.isNaN(d.getTime())) { d.setHours(23, 59, 59, 999); r.$lte = d; } }
  return Object.keys(r).length ? { createdAt: r } : {};
};

const activityFilter = (q, scope) => {
  const f = { ...scope, ...dateRange(q) };
  if (q.adminId && mongoose.isValidObjectId(q.adminId)) f.adminId = new mongoose.Types.ObjectId(q.adminId);
  if (q.outcome && ['done', 'failed', 'denied', 'sent_for_approval'].includes(q.outcome)) f.outcome = q.outcome;
  // change = API changes (older rows have no kind), view = pages opened, click = buttons / tabs clicked
  if (q.kind === 'change') f.kind = { $nin: ['view', 'click'] };
  else if (q.kind === 'view' || q.kind === 'click') f.kind = q.kind;
  else if (q.kind === 'money') f['money.title'] = { $exists: true };
  if (q.action && /^[a-z_]{2,20}$/.test(q.action)) f.action = q.action;
  if (q.who === 'others') f.isSuperAdmin = { $ne: true };
  if (q.q) {
    const rx = new RegExp(escapeRx(String(q.q).slice(0, 80)), 'i');
    const text = [{ summary: rx }, { path: rx }, { target: rx }, { adminName: rx }, { adminEmail: rx }, { message: rx }];
    if (f.$or) { f.$and = [{ $or: f.$or }, { $or: text }]; delete f.$or; } else f.$or = text;
  }
  return f;
};

const loginFilter = (q, scope) => {
  const f = { ...scope, ...dateRange(q) };
  if (q.adminId && mongoose.isValidObjectId(q.adminId)) f.adminId = new mongoose.Types.ObjectId(q.adminId);
  if (q.result === 'success') f.success = true;
  if (q.result === 'failed') f.success = false;
  if (q.q) {
    const rx = new RegExp(escapeRx(String(q.q).slice(0, 80)), 'i');
    const text = [{ email: rx }, { adminName: rx }, { ip: rx }];
    if (f.$or) { f.$and = [{ $or: f.$or }, { $or: text }]; delete f.$or; } else f.$or = text;
  }
  return f;
};

const paged = (Model, build, select) => async (req, res) => {
  try {
    const scope = await viewerScope(req);
    if (!scope) return res.status(403).json({ success: false, message: 'You do not have access to the activity logs.' });
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const filter = build(req.query, scope);
    const [items, total] = await Promise.all([
      Model.find(filter).select(select).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Model.countDocuments(filter)
    ]);
    res.json({ success: true, data: items, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Activity log error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the logs' });
  }
};

// up to 5000 rows for a CSV download (the page builds the file)
const exported = (Model, build, select) => async (req, res) => {
  try {
    const scope = await viewerScope(req);
    if (!scope) return res.status(403).json({ success: false, message: 'You do not have access to the activity logs.' });
    const items = await Model.find(build(req.query, scope)).select(select).sort({ createdAt: -1 }).limit(5000).lean();
    res.json({ success: true, data: items, capped: items.length === 5000 });
  } catch (error) {
    console.error('Activity log export error:', error);
    res.status(500).json({ success: false, message: 'Failed to export the logs' });
  }
};

exports.listActivity = paged(AdminActivity, activityFilter, '-userAgent');
exports.exportActivity = exported(AdminActivity, activityFilter, 'createdAt adminName adminEmail roleName kind target summary method path outcome statusCode message ip changes money');
exports.listLogins = paged(AdminLoginEvent, loginFilter, '');
exports.exportLogins = exported(AdminLoginEvent, loginFilter, 'createdAt adminName email success reason ip userAgent');

// GET /api/admin/activity-logs/admins — names for the filter
exports.admins = async (req, res) => {
  try {
    const scope = await viewerScope(req);
    if (!scope) return res.status(403).json({ success: false, message: 'You do not have access to the activity logs.' });
    const ids = await AdminActivity.distinct('adminId', scope);
    const loginIds = await AdminLoginEvent.distinct('adminId', { ...scope, adminId: { $ne: null } });
    const all = [...new Set([...ids, ...loginIds].map(String))];
    const admins = await Admin.find({ _id: { $in: all } }).select('name email').sort({ name: 1 }).lean();
    res.json({ success: true, data: admins });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load admins' });
  }
};

// '/admin/vendors/abc' -> the catalog page with the longest matching route ("Vendors › All Vendors")
const pageOf = (path) => {
  let best = null;
  let bestLen = -1;
  for (const p of PAGES) {
    for (const r of p.routes || []) {
      if ((path === r || path.startsWith(`${r}/`)) && r.length > bestLen) { best = p; bestLen = r.length; }
    }
  }
  return best ? { pageId: best.id, pageTitle: best.child ? `${best.parent} › ${best.child}` : best.parent } : { pageId: '', pageTitle: '' };
};
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const HOUR = 60 * 60 * 1000;

/**
 * POST /api/admin/activity-logs/ui-events  { events: [{ type: 'view' | 'click', path, label, at }] }
 * The admin panel sends what the admin opened and clicked, in small batches. Only the panel route and
 * the visible label of what was clicked are kept, never values typed into fields. Super Admins are not
 * tracked: this trail is for the admins they supervise.
 */
exports.recordUiEvents = async (req, res) => {
  try {
    const who = await adminInfo(String(req.user.id || req.user._id));
    if (!who || who.isSuperAdmin) return res.json({ success: true, recorded: 0 });
    const events = (Array.isArray(req.body?.events) ? req.body.events : []).slice(0, 50);
    const now = Date.now();
    const ip = clientIp(req);
    const userAgent = clean(req.headers['user-agent'], 200);
    const rows = [];
    for (const e of events) {
      const kind = e?.type === 'view' ? 'view' : e?.type === 'click' ? 'click' : null;
      const path = clean(e?.path, 200).split('?')[0];
      if (!kind || !/^\/admin(\/|$)/.test(path)) continue;
      const target = kind === 'click' ? clean(e?.label, 120) : '';
      if (kind === 'click' && !target) continue;
      // the panel batches events for a few seconds; keep its time unless it looks wrong
      const t = new Date(e?.at).getTime();
      const createdAt = Number.isFinite(t) && t <= now + 5000 && now - t < HOUR ? new Date(Math.min(t, now)) : new Date(now);
      const page = pageOf(path);
      const where = page.pageTitle || path;
      rows.push({
        ...who,
        kind,
        method: kind === 'view' ? 'VIEW' : 'CLICK',
        path,
        target,
        ...page,
        action: kind === 'view' ? 'open' : 'click',
        summary: kind === 'view' ? `Opened · ${where}` : `Clicked "${target}" · ${where}`,
        statusCode: 200,
        outcome: 'done',
        ip,
        userAgent,
        createdAt
      });
    }
    if (rows.length) await AdminActivity.insertMany(rows, { ordered: false });
    res.json({ success: true, recorded: rows.length });
  } catch (error) {
    console.error('Admin UI event log error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to record activity' });
  }
};

const SUPER_ROLES = ['SUPER_ADMIN', 'super_admin'];
const KIND_COUNTS = {
  total: { $sum: 1 },
  last: { $max: '$createdAt' },
  views: { $sum: { $cond: [{ $eq: ['$kind', 'view'] }, 1, 0] } },
  clicks: { $sum: { $cond: [{ $eq: ['$kind', 'click'] }, 1, 0] } },
  changes: { $sum: { $cond: [{ $in: ['$kind', ['view', 'click']] }, 0, 1] } }
};

/**
 * GET /api/admin/activity-logs/people — the admins whose logs can be opened, one card each, with when
 * they were last active and how many pages / clicks / changes are on record. The Super Admin sees every
 * admin except Super Admins (also the ones with no activity yet); others see the admins in their logs.
 */
exports.people = async (req, res) => {
  try {
    const scope = await viewerScope(req);
    if (!scope) return res.status(403).json({ success: false, message: 'You do not have access to the activity logs.' });
    const viewerIsSuper = Object.keys(scope).length === 0;

    let ids;
    if (viewerIsSuper) {
      ids = (await Admin.find({ role: { $nin: SUPER_ROLES } }).select('_id').lean()).map((a) => a._id);
    } else {
      const fromLogs = await AdminActivity.distinct('adminId', scope);
      const fromLogins = await AdminLoginEvent.distinct('adminId', { ...scope, adminId: { $ne: null } });
      ids = [...new Set([...fromLogs, ...fromLogins].map(String))].map((id) => new mongoose.Types.ObjectId(id));
    }

    const [admins, stats, logins] = await Promise.all([
      Admin.find({ _id: { $in: ids } })
        .select('name email role isActive assignedZones zoneName roleId')
        .populate('assignedZones', 'name')
        .populate('roleId', 'name')
        .lean(),
      AdminActivity.aggregate([{ $match: { ...scope, adminId: { $in: ids } } }, { $group: { _id: '$adminId', ...KIND_COUNTS } }]),
      AdminLoginEvent.aggregate([{ $match: { adminId: { $in: ids }, success: true } }, { $group: { _id: '$adminId', lastLogin: { $max: '$createdAt' } } }])
    ]);
    const statOf = new Map(stats.map((s) => [String(s._id), s]));
    const loginOf = new Map(logins.map((l) => [String(l._id), l.lastLogin]));

    const data = admins.map((a) => {
      const st = statOf.get(String(a._id)) || {};
      const zones = (a.assignedZones || []).map((z) => z?.name).filter(Boolean);
      return {
        _id: a._id,
        name: a.name || '',
        email: a.email || '',
        roleName: a.roleId?.name || String(a.role || '').replace(/_/g, ' '),
        isActive: a.isActive !== false,
        zones: zones.length ? zones : (a.zoneName ? [a.zoneName] : []),
        lastActiveAt: st.last || null,
        lastLoginAt: loginOf.get(String(a._id)) || null,
        counts: { total: st.total || 0, views: st.views || 0, clicks: st.clicks || 0, changes: st.changes || 0 }
      };
    });
    // most recently active first, then the ones with no activity yet by name
    data.sort((x, y) => (new Date(y.lastActiveAt || 0) - new Date(x.lastActiveAt || 0)) || x.name.localeCompare(y.name));
    res.json({ success: true, data });
  } catch (error) {
    console.error('Activity log people error:', error);
    res.status(500).json({ success: false, message: 'Failed to load admins' });
  }
};
