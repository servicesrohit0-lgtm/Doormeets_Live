const crypto = require('crypto');
const http = require('http');
const jwt = require('jsonwebtoken');
const Admin = require('../../models/Admin');
const Role = require('../../models/Role');
const ApprovalRequest = require('../../models/ApprovalRequest');
const { TYPE_BY_ID } = require('./approvalRules');
const { findRule, SHARED, SUPER } = require('./routeRules');
const { pagesForSettingsField } = require('./catalog');
const { pagesOf } = require('./roleService');

/** Could this role do the request's action itself? An approver must be able to (else Super Admin decides). */
const roleCanDo = (role, request) => {
  if (!role || role.isActive === false) return false;
  const rule = findRule(request.method, request.path);
  if (!rule || rule.pages === SUPER) return false;
  if (rule.pages === SHARED) return true;
  const granted = pagesOf(role);
  if (rule.action === 'SETTINGS') {
    return Object.keys(request.body || {}).every((k) => pagesForSettingsField(k).some((p) => granted[p]?.includes('configure')));
  }
  const pages = Array.isArray(rule.pages) ? rule.pages : [rule.pages];
  return pages.some((p) => granted[p]?.includes(rule.action));
};

/**
 * Maker-checker flow (Roles & Permissions, Phase 2).
 *
 *  1. guard.js sees a gated call from a role admin whose role puts that kind of action under approval
 *     -> createRequest() saves it (status pending) and the maker gets 202 "sent for approval".
 *  2. An approver (admin of the maker role's approver role, same zone, or any Super Admin) approves
 *     -> approve() replays the same API call for the maker, marked with a signed one-time header,
 *        so the normal handler does the work exactly as it would have. Rejected requests never run.
 *  3. An approver whose own role would need approval for this amount cannot finish it: the request
 *     moves up to the approver's own approver role (or the Super Admin).
 */

const isSuper = (admin) => String(admin?.role || '').toUpperCase() === 'SUPER_ADMIN';
const ROLE_FIELDS = 'name isActive zoneScope zones permissions approvalEnabled financialLimit approvalActions approverRoleId';

/** Does this role need approval for this kind of action at this amount? */
const needsApproval = (role, type, amount) => {
  if (!role || !role.approvalEnabled || !(role.approvalActions || []).includes(type)) return false;
  const t = TYPE_BY_ID.get(type);
  if (!t) return false;
  if (!t.money) return true;
  return Number(amount || 0) > Number(role.financialLimit || 0);
};

const hashBody = (method, path, body) => crypto.createHash('sha256').update(`${method} ${path} ${JSON.stringify(body || {})}`).digest('hex');

// ── signed replay header ──
const secret = () => process.env.JWT_SECRET || 'approval-replay';
const sign = (id, method, path) => crypto.createHmac('sha256', secret()).update(`${id}|${method}|${path}`).digest('hex');
const validSignature = (id, method, path, sig) => {
  if (!id || !sig) return false;
  const want = Buffer.from(sign(id, method, path));
  const got = Buffer.from(String(sig));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
};

/** Admin ids that may decide this request right now (for notifications and the counter). */
const approverQuery = (request) => {
  const zoneIds = (request.zoneIds || []).map(String);
  const superCond = { role: { $in: ['SUPER_ADMIN', 'super_admin'] } };
  if (!request.approverRoleId) return { isActive: true, ...superCond };
  const roleCond = {
    roleId: request.approverRoleId,
    _id: { $ne: request.requestedBy },
    zoneScopeMode: { $ne: 'none' },
    ...(zoneIds.length ? { $or: [{ zoneScopeMode: 'all' }, { assignedZones: { $in: zoneIds } }] } : {})
  };
  return { isActive: true, $or: [superCond, roleCond] };
};

/** Can this admin approve / reject this request? Returns { ok, reason }. */
const canDecide = async (admin, request) => {
  if (!admin || admin.isActive === false) return { ok: false, reason: 'Your account is not active.' };
  if (String(request.requestedBy) === String(admin._id)) return { ok: false, reason: 'You cannot approve your own request.' };
  if (isSuper(admin)) return { ok: true };
  if (!request.approverRoleId || !admin.roleId || String(admin.roleId) !== String(request.approverRoleId)) {
    return { ok: false, reason: `Only ${request.approverRoleName || 'the Super Admin'} can decide this request.` };
  }
  const role = await Role.findById(admin.roleId).select(ROLE_FIELDS).lean();
  if (!role || role.isActive === false) return { ok: false, reason: 'Your role is inactive.' };
  if (admin.zoneScopeMode === 'none') return { ok: false, reason: 'Your role has no zone access.' };
  if (!roleCanDo(role, request)) return { ok: false, reason: 'Your role cannot do this action itself, so only the Super Admin can decide it.' };
  const zoneIds = (request.zoneIds || []).map(String);
  if (zoneIds.length && admin.zoneScopeMode !== 'all') {
    const mine = (admin.assignedZones || []).map(String);
    if (!zoneIds.some((z) => mine.includes(z))) return { ok: false, reason: 'This request belongs to a zone you do not manage.' };
  }
  return { ok: true, role };
};

const notifyAdmins = async (adminIds, { title, message }) => {
  try {
    const { createNotification } = require('../../controllers/notificationControllers/notificationController');
    await Promise.all(adminIds.map((adminId) => createNotification({
      adminId, type: 'admin_approval_request', title, message, pushData: { type: 'admin_approval_request', link: '/admin/approvals' }
    }).catch((e) => console.error('[Approvals] notify failed:', e.message))));
  } catch (e) {
    console.error('[Approvals] notify failed:', e.message);
  }
};
const notifyApprovers = async (request) => {
  const admins = await Admin.find(approverQuery(request)).select('_id').lean();
  const amount = request.amount != null ? ` (₹${Number(request.amount).toLocaleString('en-IN')})` : '';
  await notifyAdmins(admins.map((a) => a._id), { title: 'Approval needed', message: `${request.requestedByName}: ${request.title}${amount}` });
};

/** Saves the request (or returns the same pending one if the maker sends it again). */
const createRequest = async ({ req, admin, role, gate, info }) => {
  const path = req.originalUrl.split('?')[0];
  const body = req.body || {};
  const bodyHash = hashBody(req.method, path, body);
  const existing = await ApprovalRequest.findOne({ requestedBy: admin._id, bodyHash, status: 'pending' });
  if (existing) return { request: existing, duplicate: true };

  let approverRole = role.approverRoleId ? await Role.findById(role.approverRoleId).select('name isActive permissions').lean() : null;
  // the approver role must be able to do this itself; otherwise it goes straight to the Super Admin
  if (approverRole && !roleCanDo(approverRole, { method: req.method, path, body })) approverRole = null;
  const zoneIds = (info.zoneIds && info.zoneIds.length ? info.zoneIds : (admin.assignedZones || [])).map(String);
  const request = await ApprovalRequest.create({
    type: gate.type,
    title: info.title,
    amount: info.amount ?? null,
    details: info.details || {},
    method: req.method,
    path,
    body,
    bodyHash,
    zoneIds,
    requestedBy: admin._id,
    requestedByName: admin.name || admin.email || '',
    requesterRoleId: role._id,
    requesterRoleName: role.name,
    approverRoleId: approverRole && approverRole.isActive !== false ? approverRole._id : null,
    approverRoleName: approverRole && approverRole.isActive !== false ? approverRole.name : 'Super Admin',
    history: [{ by: admin._id, byName: admin.name || '', action: 'requested' }]
  });
  notifyApprovers(request).catch(() => {});
  return { request, duplicate: false };
};

/** Calls our own API again for the maker; resolves { statusCode, body }. */
const replay = (request) => new Promise((resolve) => {
  const token = jwt.sign({ userId: String(request.requestedBy), role: 'ADMIN' }, process.env.JWT_SECRET, { expiresIn: '2m' });
  const payload = ['GET', 'DELETE'].includes(request.method) && (!request.body || !Object.keys(request.body).length) ? null : JSON.stringify(request.body || {});
  const r = http.request({
    host: '127.0.0.1',
    port: Number(process.env.PORT || 5000),
    path: request.path,
    method: request.method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      'X-Approval-Id': String(request._id),
      'X-Approval-Sig': sign(String(request._id), request.method, request.path)
    },
    timeout: 60000
  }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = null; }
      resolve({ statusCode: res.statusCode, body });
    });
  });
  r.on('timeout', () => r.destroy(new Error('The action took too long')));
  r.on('error', (e) => resolve({ statusCode: 0, body: { message: e.message } }));
  if (payload) r.write(payload);
  r.end();
});

/**
 * Approve: escalate when the amount is above the approver's own limit, otherwise run it.
 * Returns the updated request.
 */
const approve = async (requestId, approver, note = '') => {
  const request = await ApprovalRequest.findById(requestId);
  if (!request) throw Object.assign(new Error('Request not found'), { status: 404 });
  if (request.status !== 'pending') throw Object.assign(new Error(`This request is already ${request.status}.`), { status: 400 });
  const check = await canDecide(approver, request);
  if (!check.ok) throw Object.assign(new Error(check.reason), { status: 403 });

  // an approver whose own role would need approval for this cannot finish it: pass it up
  if (!isSuper(approver) && check.role && needsApproval(check.role, request.type, request.amount)) {
    const next = check.role.approverRoleId ? await Role.findById(check.role.approverRoleId).select('name isActive permissions').lean() : null;
    const nextId = next && next.isActive !== false && String(next._id) !== String(request.approverRoleId) && roleCanDo(next, request) ? next._id : null;
    request.approverRoleId = nextId;
    request.approverRoleName = nextId ? next.name : 'Super Admin';
    request.history.push({ by: approver._id, byName: approver.name || '', action: 'escalated', note: note || `Above ${check.role.name}'s limit — sent to ${request.approverRoleName}` });
    await request.save();
    notifyApprovers(request).catch(() => {});
    return request;
  }

  // claim it (only one approver can run it)
  const claimed = await ApprovalRequest.findOneAndUpdate(
    { _id: request._id, status: 'pending' },
    { $set: { status: 'processing', decidedBy: approver._id, decidedByName: approver.name || '', decidedAt: new Date(), decisionNote: note } },
    { new: true }
  );
  if (!claimed) throw Object.assign(new Error('Someone else is already deciding this request.'), { status: 409 });

  const { statusCode, body } = await replay(claimed);
  const ok = statusCode >= 200 && statusCode < 300 && !(body && body.success === false);
  claimed.status = ok ? 'approved' : 'failed';
  claimed.result = { statusCode, message: (body && (body.message || body.error)) || (ok ? 'Done' : 'The action failed') };
  claimed.history.push({ by: approver._id, byName: approver.name || '', action: ok ? 'approved' : 'failed', note: ok ? note : claimed.result.message });
  await claimed.save();
  notifyAdmins([claimed.requestedBy], {
    title: ok ? 'Request approved' : 'Approved, but the action failed',
    message: `${claimed.title} — ${ok ? `approved by ${approver.name}` : claimed.result.message}`
  }).catch(() => {});
  return claimed;
};

const reject = async (requestId, approver, note) => {
  const request = await ApprovalRequest.findById(requestId);
  if (!request) throw Object.assign(new Error('Request not found'), { status: 404 });
  if (request.status !== 'pending') throw Object.assign(new Error(`This request is already ${request.status}.`), { status: 400 });
  const check = await canDecide(approver, request);
  if (!check.ok) throw Object.assign(new Error(check.reason), { status: 403 });
  if (!String(note || '').trim()) throw Object.assign(new Error('Please write why you are rejecting it.'), { status: 400 });
  const updated = await ApprovalRequest.findOneAndUpdate(
    { _id: request._id, status: 'pending' },
    {
      $set: { status: 'rejected', decidedBy: approver._id, decidedByName: approver.name || '', decidedAt: new Date(), decisionNote: note },
      $push: { history: { by: approver._id, byName: approver.name || '', action: 'rejected', note } }
    },
    { new: true }
  );
  if (!updated) throw Object.assign(new Error('Someone else already decided this request.'), { status: 409 });
  notifyAdmins([updated.requestedBy], { title: 'Request rejected', message: `${updated.title} — ${note}` }).catch(() => {});
  return updated;
};

const cancel = async (requestId, admin) => {
  const updated = await ApprovalRequest.findOneAndUpdate(
    { _id: requestId, requestedBy: admin._id, status: 'pending' },
    { $set: { status: 'cancelled' }, $push: { history: { by: admin._id, byName: admin.name || '', action: 'cancelled' } } },
    { new: true }
  );
  if (!updated) throw Object.assign(new Error('Only your own pending request can be cancelled.'), { status: 400 });
  return updated;
};

module.exports = { needsApproval, createRequest, canDecide, approverQuery, approve, reject, cancel, validSignature, sign, isSuper, ROLE_FIELDS };
