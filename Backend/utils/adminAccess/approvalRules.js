const mongoose = require('mongoose');

/**
 * Maker-checker rules (Roles & Permissions, Phase 2).
 *
 * TYPES are what a role can put "under approval". GATES map the real admin API calls to a type and
 * say how much money the call moves, which zone it belongs to and how to describe it to the approver.
 *
 *   money types (refunds, payouts, wallet): need approval when amount > the role's financial limit
 *   other types (rates, delete):            always need approval when the type is ticked on the role
 *
 * A gate's describe() runs before the request is executed; returning null means "nothing to approve"
 * (e.g. cancelling an unpaid booking refunds ₹0, or a settings save that does not touch commission).
 */
const TYPES = [
  { id: 'refunds', label: 'Refunds', money: true, desc: 'Cancelling a paid booking (money goes back to the customer)' },
  { id: 'payouts', label: 'Vendor payouts', money: true, desc: 'Approving settlements and withdrawals' },
  { id: 'wallet', label: 'Wallet adjustments', money: true, desc: 'Customer, vendor and shop owner wallet changes, clearing dues, incentives, worker payments' },
  { id: 'rates', label: 'Rate & plan changes', money: false, desc: 'Commission & fees, plans, subscriptions, credit packages, pricing' },
  { id: 'delete', label: 'Permanent delete', money: false, desc: 'Deleting a user, vendor or worker' }
];
// Which wallets a role may adjust. Each one is a real page right (see catalog.js); the role editor shows
// a choice only for wallets whose pages the role already has (`group`).
const WALLET_KINDS = [
  { id: 'customer', label: 'Customer wallet', page: 'users_all', action: 'process', group: 'User Management' },
  { id: 'vendor', label: 'Vendor wallet', page: 'vendors_wallets', action: 'process', group: 'Vendor Management' },
  { id: 'shop', label: 'Shop owner wallet', page: 'shop_owners_all', action: 'process', group: 'Shop Owner Management' }
];
const TYPE_IDS = TYPES.map((t) => t.id);
const TYPE_BY_ID = new Map(TYPES.map((t) => [t.id, t]));

const M = (name) => require(`../../models/${name}`);
const load = (name, id, fields) => (mongoose.isValidObjectId(id) ? M(name).findById(id).select(fields).lean() : null);
const ids = (...vals) => vals.flat().filter(Boolean).map((v) => String(v._id || v));
const num = (v) => { const n = Number.parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const vendorInfo = async (id) => {
  const v = await load('Vendor', id, 'name businessName phone zoneId zoneIds');
  return v ? { name: v.businessName || v.name || 'Vendor', phone: v.phone, zoneIds: ids(v.zoneId, v.zoneIds || []) } : { name: 'Vendor', zoneIds: [] };
};
const workerInfo = async (id) => {
  const w = await load('Worker', id, 'name phone zoneId zoneIds');
  return w ? { name: w.name || 'Worker', phone: w.phone, zoneIds: ids(w.zoneId, w.zoneIds || []) } : { name: 'Worker', zoneIds: [] };
};

// What cancelling this booking gives back to the customer (same rules as the cancel handlers).
const refundOf = (b) => {
  if (!b) return 0;
  const status = String(b.paymentStatus || '').toLowerCase();
  let amount = 0;
  if (['success', 'completed', 'paid', 'partially_paid'].includes(status)) {
    amount += status === 'partially_paid' ? (b.codAdvanceAmount || 0) : (b.finalAmount || 0);
  }
  if (b.walletAmountApplied > 0 && b.walletAmountRefunded !== true) amount += b.walletAmountApplied;
  return Math.round(amount * 100) / 100;
};
const bookingRefund = async (req) => {
  const b = await load('Booking', req.params.id, 'bookingNumber serviceName paymentStatus finalAmount codAdvanceAmount walletAmountApplied walletAmountRefunded zoneId');
  if (!b) return null;
  const amount = refundOf(b);
  if (amount <= 0) return null; // nothing goes back to the customer: no money decision to make
  return {
    amount,
    title: `Cancel booking #${b.bookingNumber} and refund ${rs(amount)}`,
    zoneIds: ids(b.zoneId),
    details: { Booking: `#${b.bookingNumber}`, Service: b.serviceName, 'Refund to customer': rs(amount), Reason: req.body?.cancellationReason || req.body?.reason || '' }
  };
};

const named = async (model, id, fields = 'name title') => {
  const d = await load(model, id, fields);
  return d ? (d.name || d.title || d.businessName || String(id)) : String(id);
};
const rateGate = (what) => async (req) => {
  const verb = { POST: 'Create', PUT: 'Change', PATCH: 'Change', DELETE: 'Delete' }[req.method] || 'Change';
  const label = typeof what === 'function' ? await what(req) : what;
  return { amount: null, title: `${verb} ${label}`, zoneIds: [], details: { Change: `${verb} ${label}` } };
};

// Settings keys that count as a commission / fee change (same keys as the Commission page).
const RATE_SETTING_KEYS = ['commissionRates', 'platformFeeRates', 'commissionPercentage', 'tdsPercentage', 'tdsWithdrawalPercentage'];

const GATES = [
  // ── refunds ──
  { method: 'POST', path: '/api/admin/bookings/:id/cancel', type: 'refunds', describe: bookingRefund },
  { method: 'POST', path: '/api/admin/bookings/:id/cancel-accepted', type: 'refunds', describe: bookingRefund },
  { method: 'POST', path: '/api/admin/bookings/:id/approve-cancel', type: 'refunds', describe: bookingRefund },

  // ── payouts ──
  {
    method: 'POST', path: '/api/admin/settlements/:settlementId/approve', type: 'payouts',
    describe: async (req) => {
      const s = await load('Settlement', req.params.settlementId, 'amount vendorId status');
      if (!s) return null;
      const v = await vendorInfo(s.vendorId);
      return { amount: num(s.amount), title: `Approve settlement of ${rs(s.amount)} for ${v.name}`, zoneIds: v.zoneIds, details: { Vendor: v.name, Amount: rs(s.amount) } };
    }
  },
  {
    method: 'POST', path: '/api/admin/settlements/withdrawals/:withdrawalId/approve', type: 'payouts',
    describe: async (req) => {
      const w = await load('Withdrawal', req.params.withdrawalId, 'amount vendorId workerId');
      if (!w) return null;
      const who = w.vendorId ? await vendorInfo(w.vendorId) : await workerInfo(w.workerId);
      return { amount: num(w.amount), title: `Approve withdrawal of ${rs(w.amount)} for ${who.name}`, zoneIds: who.zoneIds, details: { To: who.name, Amount: rs(w.amount) } };
    }
  },

  // ── wallet adjustments ──
  {
    method: 'POST', path: '/api/admin/users/:id/wallet/adjust', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const u = await load('User', req.params.id, 'name phone');
      const name = u?.name || u?.phone || 'Customer';
      const kind = req.body?.type === 'debit' ? 'Debit' : 'Credit';
      return { amount, title: `${kind} ${rs(amount)} on customer ${name}'s wallet`, zoneIds: [], details: { Customer: name, Phone: u?.phone || '', Type: kind, Amount: rs(amount), Reason: req.body?.reason || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/vendors/:id/wallet/adjust', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const v = await vendorInfo(req.params.id);
      const kind = req.body?.type === 'debit' ? 'Debit' : 'Credit';
      return { amount, title: `${kind} ${rs(amount)} on ${v.name}'s wallet`, zoneIds: v.zoneIds, details: { Vendor: v.name, Type: kind, Wallet: req.body?.target || 'balance', Amount: rs(amount), Reason: req.body?.reason || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/shop-owners/:id/wallet-adjust', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const s = await load('ShopOwner', req.params.id, 'name businessName zoneId');
      const name = s ? (s.businessName || s.name) : 'Shop owner';
      const kind = req.body?.type === 'debit' ? 'Debit' : 'Credit';
      return { amount, title: `${kind} ${rs(amount)} on ${name}'s wallet`, zoneIds: ids(s?.zoneId), details: { 'Shop owner': name, Type: kind, Amount: rs(amount), Note: req.body?.description || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/settlements/vendors/:vendorId/clear-due', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const v = await vendorInfo(req.params.vendorId);
      return { amount, title: `Clear ${rs(amount)} of ${v.name}'s dues`, zoneIds: v.zoneIds, details: { Vendor: v.name, Amount: rs(amount), Method: req.body?.paymentMethod || 'cash', Reference: req.body?.paymentReference || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/vendors/:id/incentive', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const v = await vendorInfo(req.params.id);
      return { amount, title: `Give ${rs(amount)} incentive to ${v.name}`, zoneIds: v.zoneIds, details: { Vendor: v.name, Amount: rs(amount), Note: req.body?.notes || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/workers/:id/pay', type: 'wallet',
    describe: async (req) => {
      const amount = num(req.body?.amount); if (!amount || amount <= 0) return null;
      const w = await workerInfo(req.params.id);
      return { amount, title: `Record payment of ${rs(amount)} to ${w.name}`, zoneIds: w.zoneIds, details: { Worker: w.name, Amount: rs(amount), Reference: req.body?.reference || '' } };
    }
  },
  {
    method: 'POST', path: '/api/admin/bookings/:id/pay-worker', type: 'wallet',
    describe: async (req) => {
      const b = await load('Booking', req.params.id, 'bookingNumber workerShare finalAmount zoneId');
      if (!b) return null;
      const amount = num(b.workerShare || b.finalAmount || 0); if (!amount || amount <= 0) return null;
      return { amount, title: `Pay worker ${rs(amount)} for booking #${b.bookingNumber}`, zoneIds: ids(b.zoneId), details: { Booking: `#${b.bookingNumber}`, Amount: rs(amount) } };
    }
  },

  // ── rate & plan changes ──
  {
    method: 'PUT', path: '/api/admin/settings', type: 'rates',
    describe: async (req) => {
      const body = req.body || {};
      const keys = RATE_SETTING_KEYS.filter((k) => k in body);
      if (!keys.length) return null;
      const current = (await M('Settings').findOne({ type: 'global' }).select(keys.join(' ')).lean()) || {};
      const { sameValue } = require('./valueCompare');
      const changed = keys.filter((k) => !sameValue(current[k], body[k]));
      if (!changed.length) return null;
      const details = {};
      changed.forEach((k) => { details[k] = { before: current[k] ?? null, after: body[k] }; });
      return { amount: null, title: `Change commission & fees (${changed.join(', ')})`, zoneIds: [], details };
    }
  },
  {
    method: 'PUT', path: '/api/admin/painting/payout-rules', type: 'rates',
    describe: async (req) => {
      const card = (await M('PaintingRateCard').findOne({ key: 'default' }).select('advancePercent payoutRules siteCheck').lean()) || {};
      const saved = { advancePercent: card.advancePercent ?? 0, vendorLabourPercent: card.payoutRules?.vendorLabourPercent ?? 100, materialRelease: card.payoutRules?.materialRelease || 'completion', vendorAdvancePercent: card.payoutRules?.vendorAdvancePercent ?? 0, locationCheck: card.siteCheck?.enabled !== false, locationRadiusM: card.siteCheck?.radiusM ?? 300 };
      const sent = req.body || {};
      const { sameValue } = require('./valueCompare');
      const changed = Object.keys(saved).filter((k) => sent[k] !== undefined && !sameValue(saved[k], sent[k]));
      if (!changed.length) return null;
      const details = {};
      changed.forEach((k) => { details[k] = { before: saved[k] ?? null, after: sent[k] }; });
      return { amount: null, title: `Change painting payout rules (${changed.join(', ')})`, zoneIds: [], details };
    }
  },
  { method: 'POST', path: '/api/admin/plans', type: 'rates', describe: rateGate((req) => `plan "${req.body?.name || req.body?.title || 'new plan'}"`) },
  { method: 'PUT', path: '/api/admin/plans/:id', type: 'rates', describe: rateGate(async (req) => `plan "${await named('Plan', req.params.id)}"`) },
  { method: 'DELETE', path: '/api/admin/plans/:id', type: 'rates', describe: rateGate(async (req) => `plan "${await named('Plan', req.params.id)}"`) },
  { method: 'POST', path: '/api/admin/vendor-subscriptions/plans', type: 'rates', describe: rateGate((req) => `vendor subscription plan "${req.body?.name || 'new plan'}"`) },
  { method: 'PUT', path: '/api/admin/vendor-subscriptions/plans/:id', type: 'rates', describe: rateGate(async (req) => `vendor subscription plan "${await named('SubscriptionPlan', req.params.id)}"`) },
  { method: 'DELETE', path: '/api/admin/vendor-subscriptions/plans/:id', type: 'rates', describe: rateGate(async (req) => `vendor subscription plan "${await named('SubscriptionPlan', req.params.id)}"`) },
  {
    method: 'POST', path: '/api/admin/vendors/:id/subscription/assign', type: 'rates',
    describe: async (req) => { const v = await vendorInfo(req.params.id); return { amount: null, title: `Give a subscription plan to ${v.name}`, zoneIds: v.zoneIds, details: { Vendor: v.name } }; }
  },
  {
    method: 'POST', path: '/api/admin/vendors/:id/subscription/extend', type: 'rates',
    describe: async (req) => { const v = await vendorInfo(req.params.id); return { amount: null, title: `Extend ${v.name}'s subscription`, zoneIds: v.zoneIds, details: { Vendor: v.name, Days: req.body?.days ?? '' } }; }
  },
  { method: 'POST', path: '/api/admin/credit-packages', type: 'rates', describe: rateGate((req) => `credit package "${req.body?.name || 'new package'}"`) },
  { method: 'PUT', path: '/api/admin/credit-packages/:id', type: 'rates', describe: rateGate(async (req) => `credit package "${await named('CreditPackage', req.params.id)}"`) },
  { method: 'DELETE', path: '/api/admin/credit-packages/:id', type: 'rates', describe: rateGate(async (req) => `credit package "${await named('CreditPackage', req.params.id)}"`) },
  { method: 'POST', path: '/api/admin/pricing', type: 'rates', describe: rateGate('a service price') },
  { method: 'POST', path: '/api/admin/pricing/copy-zone', type: 'rates', describe: rateGate('prices by copying another zone') },
  { method: 'PUT', path: '/api/admin/pricing/:id', type: 'rates', describe: rateGate('a service price') },
  { method: 'DELETE', path: '/api/admin/pricing/:id', type: 'rates', describe: rateGate('a service price') },
  { method: 'POST', path: '/api/admin/services/:serviceId/pricing', type: 'rates', describe: rateGate(async (req) => `prices of "${await named('Service', req.params.serviceId)}"`) },
  { method: 'PUT', path: '/api/admin/consultant-pricing/:categoryId/item', type: 'rates', describe: rateGate(async (req) => `a consultant price in "${await named('Category', req.params.categoryId)}"`) },
  { method: 'DELETE', path: '/api/admin/consultant-pricing/:categoryId/item', type: 'rates', describe: rateGate(async (req) => `a consultant price in "${await named('Category', req.params.categoryId)}"`) },

  // ── permanent delete ──
  {
    method: 'DELETE', path: '/api/admin/users/:id', type: 'delete',
    describe: async (req) => { const u = await load('User', req.params.id, 'name phone'); return { amount: null, title: `Delete user ${u?.name || ''} ${u?.phone ? `(${u.phone})` : ''}`.trim(), zoneIds: [], details: { User: u?.name || req.params.id, Phone: u?.phone || '' } }; }
  },
  {
    method: 'DELETE', path: '/api/admin/vendors/:id', type: 'delete',
    describe: async (req) => { const v = await vendorInfo(req.params.id); return { amount: null, title: `Delete vendor ${v.name}${v.phone ? ` (${v.phone})` : ''}`, zoneIds: v.zoneIds, details: { Vendor: v.name, Phone: v.phone || '' } }; }
  },
  {
    method: 'DELETE', path: '/api/admin/workers/:id', type: 'delete',
    describe: async (req) => { const w = await workerInfo(req.params.id); return { amount: null, title: `Delete worker ${w.name}${w.phone ? ` (${w.phone})` : ''}`, zoneIds: w.zoneIds, details: { Worker: w.name, Phone: w.phone || '' } }; }
  }
];

// same path matching as routeRules.js
const toRegex = (path) => new RegExp('^' + path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '([^/]+)') + '/?$');
const COMPILED = GATES.map((g) => ({ ...g, re: toRegex(g.path), keys: (g.path.match(/:[A-Za-z]+/g) || []).map((k) => k.slice(1)) }));

/** The gate for this call, with its path params, or null. Exact paths win over ":id" ones. */
const findGate = (method, url) => {
  const clean = url.split('?')[0].replace(/\/+$/, '');
  const hits = COMPILED.filter((g) => g.method === method && g.re.test(clean));
  if (!hits.length) return null;
  hits.sort((a, b) => a.keys.length - b.keys.length);
  const g = hits[0];
  const m = clean.match(g.re);
  const params = {};
  g.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
  return { gate: g, params };
};

module.exports = { TYPES, TYPE_IDS, TYPE_BY_ID, WALLET_KINDS, GATES, findGate, refundOf };
