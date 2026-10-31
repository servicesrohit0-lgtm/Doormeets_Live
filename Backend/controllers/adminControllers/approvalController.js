const mongoose = require('mongoose');
const Admin = require('../../models/Admin');
const ApprovalRequest = require('../../models/ApprovalRequest');
const { TYPES } = require('../../utils/adminAccess/approvalRules');
const { canDecide, approve, reject, cancel, isSuper } = require('../../utils/adminAccess/approvalService');

/**
 * Approvals (maker-checker, Roles & Permissions Phase 2). Open to every admin; each list only shows
 * what that admin made or may decide. Mounted at /api/admin/approvals.
 */

const me = (req) => Admin.findById(req.user.id || req.user._id).select('name email role roleId isActive zoneScopeMode assignedZones').lean();

// requests this admin may decide (same rules as approvalService.canDecide, as a query)
const decidableFilter = (admin) => {
  if (isSuper(admin)) return { requestedBy: { $ne: admin._id } };
  if (!admin.roleId || admin.zoneScopeMode === 'none') return { _id: null };
  const f = { approverRoleId: admin.roleId, requestedBy: { $ne: admin._id } };
  if (admin.zoneScopeMode !== 'all') {
    f.$or = [{ zoneIds: { $size: 0 } }, { zoneIds: { $in: (admin.assignedZones || []).map(String) } }];
  }
  return f;
};

const shape = (r, admin, decidable) => ({
  _id: r._id,
  type: r.type,
  title: r.title,
  amount: r.amount,
  details: r.details,
  zones: (r.zoneIds || []).map((z) => (z && z.name ? z.name : String(z))),
  requestedBy: r.requestedBy,
  requestedByName: r.requestedByName,
  requesterRoleName: r.requesterRoleName,
  approverRoleName: r.approverRoleName,
  status: r.status,
  decidedByName: r.decidedByName,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  result: r.result,
  history: r.history,
  createdAt: r.createdAt,
  mine: String(r.requestedBy) === String(admin._id),
  canDecide: r.status === 'pending' && decidable
});

// GET /api/admin/approvals?box=todo|mine|all&status=pending|done|all&page=1
exports.list = async (req, res) => {
  try {
    const admin = await me(req);
    if (!admin) return res.status(401).json({ success: false, message: 'Please login again.' });
    const box = ['todo', 'mine', 'all'].includes(req.query.box) ? req.query.box : 'todo';
    const status = req.query.status || (box === 'todo' ? 'pending' : 'all');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));

    let filter;
    if (box === 'mine') filter = { requestedBy: admin._id };
    else if (box === 'all') {
      if (!isSuper(admin)) return res.status(403).json({ success: false, message: 'Only the Super Admin can see every request.' });
      filter = {};
    } else filter = decidableFilter(admin);

    if (status === 'pending') filter = { ...filter, status: 'pending' };
    else if (status === 'done') filter = { ...filter, status: { $ne: 'pending' } };
    if (req.query.type && TYPES.some((t) => t.id === req.query.type)) filter = { ...filter, type: req.query.type };

    const [items, total] = await Promise.all([
      ApprovalRequest.find(filter).select('-body -bodyHash').populate('zoneIds', 'name').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      ApprovalRequest.countDocuments(filter)
    ]);
    const decidable = box === 'todo';
    res.json({ success: true, data: items.map((r) => shape(r, admin, decidable && String(r.requestedBy) !== String(admin._id))), total, page, pages: Math.ceil(total / limit), types: TYPES });
  } catch (error) {
    console.error('List approvals error:', error);
    res.status(500).json({ success: false, message: 'Failed to load approval requests' });
  }
};

// GET /api/admin/approvals/count — pending requests waiting for this admin
exports.count = async (req, res) => {
  try {
    const admin = await me(req);
    if (!admin) return res.json({ success: true, data: { todo: 0, minePending: 0 } });
    const [todo, minePending] = await Promise.all([
      ApprovalRequest.countDocuments({ ...decidableFilter(admin), status: 'pending' }),
      ApprovalRequest.countDocuments({ requestedBy: admin._id, status: 'pending' })
    ]);
    res.json({ success: true, data: { todo, minePending } });
  } catch (error) {
    res.json({ success: true, data: { todo: 0, minePending: 0 } });
  }
};

// GET /api/admin/approvals/:id
exports.getOne = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Request not found' });
    const admin = await me(req);
    const r = await ApprovalRequest.findById(req.params.id).select('-body -bodyHash').populate('zoneIds', 'name').lean();
    if (!r) return res.status(404).json({ success: false, message: 'Request not found' });
    const check = await canDecide(admin, { ...r, zoneIds: (r.zoneIds || []).map((z) => z._id || z) });
    const mine = String(r.requestedBy) === String(admin._id);
    if (!mine && !check.ok && !isSuper(admin)) return res.status(403).json({ success: false, message: 'You cannot see this request.' });
    res.json({ success: true, data: shape(r, admin, check.ok) });
  } catch (error) {
    console.error('Get approval error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the request' });
  }
};

const decide = (fn, okMessage) => async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Request not found' });
    const admin = await me(req);
    const note = String(req.body?.note || '').slice(0, 500);
    const r = await fn(req.params.id, admin, note);
    const message = typeof okMessage === 'function' ? okMessage(r) : okMessage;
    res.json({ success: r.status !== 'failed', message, data: { _id: r._id, status: r.status, result: r.result, approverRoleName: r.approverRoleName } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    console.error('Approval decision error:', error);
    res.status(500).json({ success: false, message: 'Failed to save the decision' });
  }
};

exports.approve = decide(approve, (r) => (r.status === 'approved' ? `Approved and done: ${r.result?.message || r.title}`
  : r.status === 'failed' ? `Approved, but the action failed: ${r.result?.message || ''}`
    : `Above your limit — sent to ${r.approverRoleName} for approval`));
exports.reject = decide(reject, 'Request rejected');
exports.cancel = decide((id, admin) => cancel(id, admin), 'Request cancelled');
