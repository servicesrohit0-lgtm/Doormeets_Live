const Admin = require('../../models/Admin');
const Role = require('../../models/Role');
const Settings = require('../../models/Settings');
const { verifyAccessToken } = require('../tokenService');
const { findRule, SHARED, SUPER } = require('./routeRules');
const { PAGE_BY_ID, ACTIONS, pagesForSettingsField } = require('./catalog');
const { pagesOf } = require('./roleService');
const ApprovalRequest = require('../../models/ApprovalRequest');
const { findGate, TYPE_BY_ID } = require('./approvalRules');
const { needsApproval, createRequest, validSignature } = require('./approvalService');
const walletBudget = require('./walletBudget');

/**
 * Roles & Permissions API guard (mounted once in server.js, before the admin routes).
 *
 * Only admins that have a Role are checked here: Super Admins pass, admins without a role keep the
 * older checks on each route. For a role admin every admin API must match a rule in routeRules.js and
 * the role must grant that page + action; anything unmatched is refused (fail closed).
 */
const ADMIN_PATH = /^\/api\/(admin(\/|$)|commissions\/admin|notifications\/admin|stock\/admin)/;
const TTL_MS = 5000;
const adminCache = new Map(); // adminId -> { at, data }
const roleCache = new Map(); // roleId  -> { at, data }

const invalidateRoleCache = (roleId) => { if (roleId) roleCache.delete(String(roleId)); else roleCache.clear(); adminCache.clear(); };

const loadAdmin = async (id) => {
  const hit = adminCache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const data = await Admin.findById(id).select('role roleId isActive').lean();
  adminCache.set(id, { at: Date.now(), data });
  return data;
};

const loadRole = async (id) => {
  const key = String(id);
  const hit = roleCache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const data = await Role.findById(id).select('name isActive permissions approvalEnabled financialLimit walletLimitPeriod approvalActions approverRoleId').lean();
  roleCache.set(key, { at: Date.now(), data });
  return data;
};

const { sameValue } = require('./valueCompare');

const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const actionLabel = (a) => (ACTIONS.find((x) => x.id === a)?.label || a).toLowerCase();
const deny = (res, message) => res.status(403).json({ success: false, code: 'PERMISSION_DENIED', message });

/**
 * Maker-checker (Phase 2): when the role puts this kind of action under approval, save it as a request
 * instead of running it. Returns true when the response was sent.
 */
const holdForApproval = async (req, res, adminId, role) => {
  if (!role.approvalEnabled || !(role.approvalActions || []).length) return false;
  const hit = findGate(req.method, req.originalUrl);
  if (!hit || !role.approvalActions.includes(hit.gate.type)) return false;
  const info = await hit.gate.describe({ method: req.method, params: hit.params, body: req.body || {} });
  if (!info) return false;

  let limit = '';
  if (hit.gate.type === 'wallet') {
    // wallet: the limit is a total over the role's period; a change bigger than what is left goes for approval in full
    const budget = await walletBudget.budgetFor(adminId, role);
    const amount = Number(info.amount || 0);
    if (amount <= budget.left) {
      const usageId = await walletBudget.reserve({ adminId, roleId: role._id, amount, title: info.title, req });
      res.on('finish', () => { if (res.statusCode >= 300) walletBudget.release(usageId); });
      return false;
    }
    // ask first: the page shows "limit reached, send for approval?" and sends again with this header
    if (req.headers['x-confirm-approval'] !== '1') {
      res.status(409).json({
        success: false,
        limitReached: true,
        amount,
        ...budget,
        message: `${walletBudget.limitText(budget)}. ${rs(amount)} is more than what is left, so it needs approval.`
      });
      return true;
    }
    limit = ` ${walletBudget.limitText(budget)}.`;
  } else {
    if (!needsApproval(role, hit.gate.type, info.amount)) return false;
    if (TYPE_BY_ID.get(hit.gate.type)?.money) limit = ` Your limit is ${rs(role.financialLimit)}.`;
  }
  const admin = await Admin.findById(adminId).select('name email assignedZones').lean();
  const { request, duplicate } = await createRequest({ req, admin, role, gate: hit.gate, info });
  res.status(202).json({
    success: false,
    pendingApproval: true,
    approvalId: String(request._id),
    message: duplicate
      ? `This is already waiting for approval by ${request.approverRoleName}.`
      : `Sent for approval to ${request.approverRoleName}: ${request.title}.${limit}`
  });
  return true;
};

const adminAccessGuard = async (req, res, next) => {
  try {
    if (!ADMIN_PATH.test(req.path) || req.method === 'OPTIONS') return next();

    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return next(); // the route's own authenticate answers 401

    let decoded;
    try { decoded = verifyAccessToken(header.slice(7)); } catch { return next(); }
    if (!decoded || !['ADMIN', 'admin', 'super_admin'].includes(decoded.role)) return next();

    // An approved maker-checker request being run (see approvalService.replay): it was already
    // checked when it was made and approved by an approver, so let it through once.
    const approvalId = req.headers['x-approval-id'];
    if (approvalId) {
      const path = req.originalUrl.split('?')[0];
      if (!validSignature(String(approvalId), req.method, path, req.headers['x-approval-sig'])) return deny(res, 'Invalid approval.');
      const approved = await ApprovalRequest.findOne({ _id: approvalId, status: 'processing', requestedBy: decoded.userId, method: req.method, path }).select('_id').lean();
      if (!approved) return deny(res, 'This approval is not valid any more.');
      req.approvalRequestId = String(approved._id);
      return next();
    }

    const admin = await loadAdmin(String(decoded.userId));
    if (!admin) return next();
    if (String(admin.role || '').toUpperCase() === 'SUPER_ADMIN') return next();
    if (!admin.roleId) return next(); // admin without a role: older per-route checks apply

    const rule = findRule(req.method, req.originalUrl.split('?')[0]);
    if (!rule) {
      console.warn(`[AdminAccess] no permission rule for ${req.method} ${req.originalUrl.split('?')[0]} — refused`);
      return deny(res, 'You do not have permission for this action.');
    }
    if (rule.pages === SHARED || rule.pages === SUPER) return next();

    const role = await loadRole(admin.roleId);
    if (!role || role.isActive === false) return deny(res, 'Your role is inactive. Contact the Super Admin.');
    const granted = pagesOf(role);
    const pages = Array.isArray(rule.pages) ? rule.pages : [rule.pages];

    if (rule.action === 'SETTINGS') {
      // Every setting being CHANGED must belong to a page this role may configure. Many screens send
      // back the whole form, so a key the role may not change is dropped when its value is unchanged
      // and refused only when it really differs from what is saved.
      const body = req.body || {};
      const notAllowed = Object.keys(body).filter((k) => !pagesForSettingsField(k).some((p) => granted[p]?.includes('configure')));
      if (notAllowed.length) {
        const current = (await Settings.findOne({ type: 'global' }).lean()) || {};
        const changed = notAllowed.filter((k) => !sameValue(current[k], body[k]));
        if (changed.length) return deny(res, `You do not have permission to change: ${changed.join(', ')}.`);
        notAllowed.forEach((k) => delete body[k]);
      }
      if (await holdForApproval(req, res, admin._id, role)) return;
      return next();
    }

    if (pages.some((p) => granted[p]?.includes(rule.action))) {
      if (await holdForApproval(req, res, admin._id, role)) return;
      return next();
    }

    const title = PAGE_BY_ID.get(pages[0]);
    const where = title ? (title.child || title.parent) : 'this page';
    return deny(res, `You do not have permission to ${actionLabel(rule.action)} on ${where}.`);
  } catch (err) {
    console.error('[AdminAccess] guard error:', err);
    return res.status(500).json({ success: false, message: 'Permission check failed' });
  }
};

module.exports = { adminAccessGuard, invalidateRoleCache };
