const mongoose = require('mongoose');
const Admin = require('../../models/Admin');
const AdminActivity = require('../../models/AdminActivity');
const AdminLoginEvent = require('../../models/AdminLoginEvent');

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
  if (q.q) {
    const rx = new RegExp(escapeRx(String(q.q).slice(0, 80)), 'i');
    const text = [{ summary: rx }, { path: rx }, { adminName: rx }, { adminEmail: rx }, { message: rx }];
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
exports.exportActivity = exported(AdminActivity, activityFilter, 'createdAt adminName adminEmail roleName summary method path outcome statusCode message ip changes');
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
