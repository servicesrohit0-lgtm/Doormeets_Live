const Admin = require('../../models/Admin');
const Role = require('../../models/Role');
const Settings = require('../../models/Settings');
const { verifyAccessToken } = require('../tokenService');
const { findRule, SHARED, SUPER } = require('./routeRules');
const { PAGE_BY_ID, ACTIONS, pagesForSettingsField } = require('./catalog');
const { pagesOf } = require('./roleService');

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
  const data = await Role.findById(id).select('name isActive permissions').lean();
  roleCache.set(key, { at: Date.now(), data });
  return data;
};

// Loose equality for a value saved in Mongo vs the same value sent back by a form ("5" vs 5, ids vs strings).
const normalise = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (Array.isArray(v)) return v.map(normalise);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (typeof v.toHexString === 'function') return v.toHexString();
    return Object.keys(v).filter((k) => k !== '_id').sort().reduce((o, k) => { o[k] = normalise(v[k]); return o; }, {});
  }
  if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))) return Number(v);
  return v;
};
const sameValue = (a, b) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

const actionLabel = (a) => (ACTIONS.find((x) => x.id === a)?.label || a).toLowerCase();
const deny = (res, message) => res.status(403).json({ success: false, code: 'PERMISSION_DENIED', message });

const adminAccessGuard = async (req, res, next) => {
  try {
    if (!ADMIN_PATH.test(req.path) || req.method === 'OPTIONS') return next();

    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return next(); // the route's own authenticate answers 401

    let decoded;
    try { decoded = verifyAccessToken(header.slice(7)); } catch { return next(); }
    if (!decoded || !['ADMIN', 'admin', 'super_admin'].includes(decoded.role)) return next();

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
      return next();
    }

    if (pages.some((p) => granted[p]?.includes(rule.action))) return next();

    const title = PAGE_BY_ID.get(pages[0]);
    const where = title ? (title.child || title.parent) : 'this page';
    return deny(res, `You do not have permission to ${actionLabel(rule.action)} on ${where}.`);
  } catch (err) {
    console.error('[AdminAccess] guard error:', err);
    return res.status(500).json({ success: false, message: 'Permission check failed' });
  }
};

module.exports = { adminAccessGuard, invalidateRoleCache };
