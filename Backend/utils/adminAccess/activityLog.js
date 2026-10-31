const mongoose = require('mongoose');
const Admin = require('../../models/Admin');
const Role = require('../../models/Role');
const AdminActivity = require('../../models/AdminActivity');
const AdminLoginEvent = require('../../models/AdminLoginEvent');
const { verifyAccessToken } = require('../tokenService');
const { findRule, SHARED, SUPER } = require('./routeRules');
const { PAGE_BY_ID, ACTIONS } = require('./catalog');
const { sameValue } = require('./valueCompare');
const { moneyBefore, moneyAfter } = require('./moneyLog');

/**
 * Activity log (Roles & Permissions, Phase 2). Mounted before the access guard so refused and
 * "sent for approval" calls are recorded too. Records every non-GET admin API call: who, what page,
 * what action, the outcome, the values sent (secrets hidden) and — for edits of the main records —
 * the values before the change.
 */
const ADMIN_PATH = /^\/api\/(admin(\/|$)|commissions\/admin|stock\/admin)/;
// noise that is not a change of platform data
const SKIP = [/^\/api\/admin\/auth\//, /\/(mark-read|read-all|mark-all-read|read)$/, /^\/api\/admin\/activity-logs\/ui-events/];
const SECRET = /pass(word)?|secret|token|otp|api[-_]?key|private|credential/i;

const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || req.socket?.remoteAddress || '';

// copy of a request body that is safe and small enough to keep
const sanitize = (v, depth = 0) => {
  if (v === null || v === undefined) return v;
  if (depth > 4) return '[…]';
  if (typeof v === 'string') return v.length > 300 ? `${v.slice(0, 300)}…` : v;
  if (typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice(0, 30).map((x) => sanitize(x, depth + 1)).concat(v.length > 30 ? [`…${v.length - 30} more`] : []);
  if (typeof v.toHexString === 'function') return v.toHexString();
  const out = {};
  Object.keys(v).slice(0, 60).forEach((k) => { out[k] = SECRET.test(k) ? '[hidden]' : sanitize(v[k], depth + 1); });
  return out;
};

// PUT/PATCH /api/admin/<base>/<id> -> model, so the values before the edit can be read
const EDITABLE = [
  ['users', 'User'], ['vendors', 'Vendor'], ['workers', 'Worker'], ['plans', 'Plan'], ['credit-packages', 'CreditPackage'],
  ['vendor-subscriptions/plans', 'SubscriptionPlan'], ['pricing', 'PricingConfig'], ['roles', 'Role'], ['admins', 'Admin'],
  ['categories', 'Category'], ['services', 'Service'], ['brands', 'Brand'], ['zones', 'Zone'], ['promos', 'PromoCode'], ['vouchers', 'Voucher'], ['shop-owners', 'ShopOwner']
].map(([base, model]) => ({ re: new RegExp(`^/api/admin/${base}/([a-f0-9]{24})/?$`, 'i'), model }));

const valuesBefore = async (req) => {
  if (!['PUT', 'PATCH'].includes(req.method)) return [];
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return [];
  const path = req.originalUrl.split('?')[0];
  let doc = null;
  if (/^\/api\/admin\/settings\/?$/.test(path)) {
    doc = await require('../../models/Settings').findOne({ type: 'global' }).lean();
  } else {
    const hit = EDITABLE.find((e) => e.re.test(path));
    if (!hit) return [];
    const id = path.match(hit.re)[1];
    doc = await require(`../../models/${hit.model}`).findById(id).lean();
  }
  if (!doc) return [];
  return Object.keys(body)
    .filter((k) => !SECRET.test(k) && !['_id', 'createdAt', 'updatedAt', '__v'].includes(k) && !sameValue(doc[k], body[k]))
    .slice(0, 40)
    .map((k) => ({ field: k, before: sanitize(doc[k]), after: sanitize(body[k]) }));
};

const adminCache = new Map();
const adminInfo = async (id) => {
  const hit = adminCache.get(id);
  if (hit && Date.now() - hit.at < 30000) return hit.data;
  const a = await Admin.findById(id).select('name email role roleId assignedZones').lean();
  const role = a?.roleId ? await Role.findById(a.roleId).select('name').lean() : null;
  const data = a ? {
    adminId: a._id, adminName: a.name || '', adminEmail: a.email || '',
    isSuperAdmin: String(a.role || '').toUpperCase() === 'SUPER_ADMIN',
    roleName: role?.name || (String(a.role || '').toUpperCase() === 'SUPER_ADMIN' ? 'Super Admin' : String(a.role || '')),
    zoneIds: a.assignedZones || []
  } : null;
  adminCache.set(id, { at: Date.now(), data });
  return data;
};

// Settings are one shared document saved through PUT /api/admin/settings, so the part that was changed
// is named from the fields sent (the panel shows the same names; see admin/utils/activityLabels.js).
const SETTINGS_SECTIONS = [
  [/^loginReminder/, 'Login Reminder'],
  [/^numberMasking/, 'Number Masking'],
  [/^(minuteSlots|minuteSlotInterval|minuteWholeDay|slots|slotInterval|sameDaySlot)/i, 'Booking Slots'],
  [/^(razorpay|isOnlinePaymentEnabled|codAdvance)/, 'Payments'],
  [/^(cloudinary|storageProvider)/, 'File Storage'],
  [/^reviewerKudwa/, 'App Store Review Mode'],
  [/^(company|invoice|partnerInvoice|sacCode|platformSacCode)/, 'Company & Invoice'],
  [/^(serviceGst|partsGst|vendorCgst|vendorSgst|vendorTaxRates|tds)/, 'GST & Tax'],
  [/^(support|twitterUrl|instagramUrl|youtubeUrl|linkedinUrl)/, 'Support & Social Links'],
  [/^(privacyPolicy|termsAndConditions)$/, 'Privacy & Terms'],
  [/^(instantBooking|isInstantBookingEnabled|showArrivalTime)/, 'Instant Booking'],
  [/^loyaltyPoints/, 'Loyalty Points'],
  [/^(referral|shopReferral)/, 'Referrals'],
  [/^(commission|platformFee)/, 'Commission & Platform Fees'],
  [/^mcq/, 'MCQ Test'],
  [/^policeVerification/, 'Police Verification'],
  [/^(cancellationPenalty|visitedCharges)/, 'Cancellation & Visit Charges'],
  [/^(maxSearchTime|waveDuration|searchRadius)/, 'Vendor Search'],
  [/^(vendorBusy|vendorStale|vendorCashLimit|walletCredit|maxWalletUsage)/, 'Vendors & Wallet'],
  [/^(rescheduleResponse|bookingReminder)/, 'Booking Reminders'],
  [/^levelConfig$/, 'Vendor Levels'],
  [/^aboutPageConfig$/, 'About Page'],
  [/^cancellationPageConfig$/, 'Cancellation Policy Page'],
  [/^userPlanPageConfig$/, 'Plans Page']
];
const settingsSections = (body) => {
  const names = [];
  Object.keys(body && typeof body === 'object' ? body : {}).forEach((k) => {
    const name = (SETTINGS_SECTIONS.find(([re]) => re.test(k)) || [null, 'General'])[1];
    if (!names.includes(name)) names.push(name);
  });
  return names;
};

const describe = (method, path, body) => {
  if (method === 'PUT' && /^\/api\/admin\/settings\/?$/.test(path)) {
    const names = settingsSections(body);
    const label = names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '') : 'General';
    return { pageId: 'settings', pageTitle: `Settings › ${label}`, action: 'configure', summary: `Changed settings · ${label}` };
  }
  const decision = path.match(/^\/api\/admin\/approvals\/[^/]+\/(approve|reject|cancel)$/);
  if (decision) return { pageId: 'approvals', pageTitle: 'Approvals', action: decision[1] === 'cancel' ? 'edit' : 'approve', summary: `${{ approve: 'Approve', reject: 'Reject', cancel: 'Cancel' }[decision[1]]} an approval request` };
  const rule = findRule(method, path);
  if (!rule) return { pageId: '', pageTitle: '', action: '', summary: `${method} ${path}` };
  const pages = Array.isArray(rule.pages) ? rule.pages : [rule.pages];
  const page = rule.pages === SHARED || rule.pages === SUPER ? null : PAGE_BY_ID.get(pages[0]);
  const pageTitle = page ? (page.child ? `${page.parent} › ${page.child}` : page.parent) : '';
  const action = rule.action === 'SETTINGS' ? 'configure' : rule.action;
  const label = ACTIONS.find((a) => a.id === action)?.label || action;
  return { pageId: page?.id || '', pageTitle, action, summary: pageTitle ? `${label} · ${pageTitle}` : `${label} · ${path.replace(/^\/api\/admin\/?/, '')}` };
};

const activityLogger = async (req, res, next) => {
  try {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !ADMIN_PATH.test(req.path)) return next();
    const path = req.originalUrl.split('?')[0];
    if (SKIP.some((re) => re.test(path))) return next();
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return next();
    let decoded;
    try { decoded = verifyAccessToken(header.slice(7)); } catch { return next(); }
    if (!decoded || !['ADMIN', 'admin', 'super_admin'].includes(decoded.role)) return next();

    const body = sanitize(req.body && Object.keys(req.body).length ? req.body : null);
    let changes = [];
    try { changes = await valuesBefore(req); } catch { changes = []; }
    const moneyHit = await moneyBefore(req);

    // keep the JSON the handler answers with (outcome + message)
    let answer = null;
    const json = res.json.bind(res);
    res.json = (payload) => { answer = payload; return json(payload); };

    res.on('finish', () => {
      (async () => {
        const who = await adminInfo(String(decoded.userId));
        if (!who) return;
        const code = res.statusCode;
        const outcome = answer?.pendingApproval ? 'sent_for_approval'
          : code === 403 ? 'denied'
            : code >= 200 && code < 300 && answer?.success !== false ? 'done' : 'failed';
        const approvalId = req.approvalRequestId; // set by the guard only for a verified approved request
        const money = outcome === 'done' ? await moneyAfter(moneyHit) : moneyHit?.money || null;
        const described = describe(req.method, path, req.body);
        if (money) {
          const rupees = money.amount !== null && money.amount !== undefined ? ` · ₹${Number(money.amount).toLocaleString('en-IN')}` : '';
          described.summary = `${money.title}${rupees}${money.party ? ` · ${money.party}` : ''}`;
        }
        await AdminActivity.create({
          ...who,
          method: req.method,
          path,
          ...described,
          ...(money ? { money } : {}),
          statusCode: code,
          outcome,
          message: String(answer?.message || '').slice(0, 300),
          changes: outcome === 'done' ? changes : [],
          body,
          approvalRequestId: approvalId && mongoose.isValidObjectId(approvalId) ? approvalId : null,
          ip: approvalId ? 'approved request' : clientIp(req),
          userAgent: String(req.headers['user-agent'] || '').slice(0, 200)
        });
      })().catch((e) => console.error('[ActivityLog] write failed:', e.message));
    });
  } catch (e) {
    console.error('[ActivityLog] error:', e.message);
  }
  return next();
};

/** Called by the admin login handler for every attempt. Never throws. */
const recordLogin = (req, { admin = null, email = '', success, reason = '' }) => {
  AdminLoginEvent.create({
    adminId: admin?._id || null,
    adminName: admin?.name || '',
    email: String(email || admin?.email || '').toLowerCase().slice(0, 200),
    isSuperAdmin: String(admin?.role || '').toUpperCase() === 'SUPER_ADMIN',
    zoneIds: admin?.assignedZones || [],
    success: !!success,
    reason,
    ip: clientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200)
  }).catch((e) => console.error('[LoginHistory] write failed:', e.message));
};

module.exports = { activityLogger, recordLogin, sanitize, adminInfo, clientIp, describe, settingsSections };
