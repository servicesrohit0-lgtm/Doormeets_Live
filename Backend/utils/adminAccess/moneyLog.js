/**
 * Money details for the admin activity log.
 *
 * Approving a withdrawal, refunding a booking or adjusting a wallet usually sends little or no body, so
 * the plain log row could not say how much money moved or whose it was. For those routes the record is
 * read just before the handler runs (who, how much, the balance before) and, for wallet changes, again
 * after it finished (the balance after). The result is kept on the row as `money`.
 */
const ID = '([a-f0-9]{24})';
const name = (p) => (p && (p.businessName || p.name)) || '';
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
// the vendor's spendable balance is earnings + incentives (an admin credit goes to incentives)
const vendorWallet = (w = {}) => {
  const earnings = num(w.earnings) ?? 0;
  const incentives = num(w.incentives) ?? 0;
  return { balance: Math.round((earnings + incentives) * 100) / 100, dues: num(w.dues) ?? 0, credits: num(w.credits) ?? 0, cashLimit: num(w.cashLimit) };
};

const loadVendor = (id) => require('../../models/Vendor').findById(id).select('name businessName wallet').lean();

const ROUTES = [
  {
    re: new RegExp(`^/api/admin/settlements/withdrawals/${ID}/(approve|reject)$`, 'i'),
    before: async ([id, act]) => {
      const w = await require('../../models/Withdrawal').findById(id).populate('vendorId', 'name businessName').populate('workerId', 'name').lean();
      if (!w) return null;
      return {
        title: act === 'approve' ? 'Withdrawal approved' : 'Withdrawal rejected',
        party: name(w.vendorId) || name(w.workerId),
        amount: num(w.amount),
        details: [['Net amount paid', num(w.netAmount), true], ['TDS', num(w.tdsAmount), true], ['Status before', w.status]]
      };
    }
  },
  {
    re: new RegExp(`^/api/admin/settlements/${ID}/(approve|reject)$`, 'i'),
    before: async ([id, act]) => {
      const s = await require('../../models/Settlement').findById(id).populate('vendorId', 'name businessName').lean();
      if (!s) return null;
      return {
        title: act === 'approve' ? 'Settlement approved' : 'Settlement rejected',
        party: name(s.vendorId),
        amount: num(s.amount),
        details: [['Payment method', s.paymentMethod], ['Reference', s.paymentReference], ['Status before', s.status]]
      };
    }
  },
  {
    re: new RegExp(`^/api/admin/vendors/${ID}/wallet/adjust$`, 'i'),
    before: async ([id], body) => {
      const v = await loadVendor(id);
      if (!v) return null;
      const w = vendorWallet(v.wallet);
      const target = body?.target === 'dues' ? 'dues' : 'balance';
      return {
        title: `Wallet ${body?.type === 'debit' ? 'debited' : 'credited'} (${target === 'dues' ? 'dues' : 'balance'})`,
        party: name(v),
        amount: num(body?.amount),
        details: [['Reason', body?.reason], ['Wallet balance before', w.balance, true], ['Dues before', w.dues, true]]
      };
    },
    after: async ([id]) => {
      const v = await loadVendor(id);
      if (!v) return [];
      const w = vendorWallet(v.wallet);
      return [['Wallet balance after', w.balance, true], ['Dues after', w.dues, true]];
    }
  },
  {
    re: new RegExp(`^/api/admin/users/${ID}/wallet/adjust$`, 'i'),
    before: async ([id], body) => {
      const u = await require('../../models/User').findById(id).select('name phone wallet').lean();
      if (!u) return null;
      return {
        title: `Customer wallet ${body?.type === 'debit' ? 'debited' : 'credited'}`,
        party: u.name || u.phone || 'Customer',
        amount: num(body?.amount),
        details: [['Reason', body?.reason], ['Wallet balance before', num(u.wallet?.balance) ?? 0, true]]
      };
    },
    after: async ([id]) => {
      const u = await require('../../models/User').findById(id).select('wallet').lean();
      return u ? [['Wallet balance after', num(u.wallet?.balance) ?? 0, true]] : [];
    }
  },
  {
    re: new RegExp(`^/api/admin/vendors/${ID}/wallet/freeze$`, 'i'),
    before: async ([id], body) => {
      const v = await loadVendor(id);
      if (!v) return null;
      const w = vendorWallet(v.wallet);
      return { title: body?.freeze === false ? 'Wallet unfrozen' : 'Wallet frozen', party: name(v), amount: null, details: [['Wallet balance', w.balance, true], ['Dues', w.dues, true], ['Reason', body?.reason]] };
    }
  },
  {
    re: new RegExp(`^/api/admin/shop-owners/${ID}/wallet-adjust$`, 'i'),
    before: async ([id], body) => {
      const o = await require('../../models/ShopOwner').findById(id).select('name businessName shopName wallet').lean();
      if (!o) return null;
      return {
        title: `Shop wallet ${body?.type === 'debit' ? 'debited' : 'credited'}`,
        party: o.shopName || name(o),
        amount: num(body?.amount),
        details: [['Reason', body?.description], ['Balance before', num(o.wallet?.balance) ?? 0, true]]
      };
    },
    after: async ([id]) => {
      const o = await require('../../models/ShopOwner').findById(id).select('wallet').lean();
      return o ? [['Balance after', num(o.wallet?.balance) ?? 0, true]] : [];
    }
  },
  {
    re: new RegExp(`^/api/admin/settlements/vendors/${ID}/(clear-due|cash-limit|block|unblock)$`, 'i'),
    before: async ([id, act], body) => {
      const v = await loadVendor(id);
      if (!v) return null;
      const w = vendorWallet(v.wallet);
      const titles = { 'clear-due': 'Vendor due cleared', 'cash-limit': 'Cash limit changed', block: 'Vendor blocked for dues', unblock: 'Vendor unblocked' };
      const details = [['Dues before', w.dues, true]];
      if (act === 'cash-limit') details.push(['Cash limit before', w.cashLimit, true], ['New cash limit', num(body?.limit), true]);
      if (act === 'clear-due') details.push(['Payment method', body?.paymentMethod], ['Reference', body?.paymentReference]);
      if (body?.reason) details.push(['Reason', body.reason]);
      return { title: titles[act], party: name(v), amount: act === 'clear-due' ? num(body?.amount) : null, details };
    },
    after: async ([id, act]) => {
      if (act !== 'clear-due') return [];
      const v = await loadVendor(id);
      return v ? [['Dues after', vendorWallet(v.wallet).dues, true]] : [];
    }
  },
  {
    re: new RegExp(`^/api/admin/bookings/${ID}/(cancel|cancel-accepted|request-cancel|self/addon-payment/collect-cash)$`, 'i'),
    before: async ([id, act]) => {
      const b = await require('../../models/Booking').findById(id).select('bookingNumber finalAmount totalAmount paymentStatus paymentMethod status userId').populate('userId', 'name').lean();
      if (!b) return null;
      const titles = { cancel: 'Booking cancelled (refund)', 'cancel-accepted': 'Accepted booking cancelled (refund)', 'request-cancel': 'Cancellation requested', 'self/addon-payment/collect-cash': 'Cash collected for add-on' };
      return {
        title: titles[act] || 'Booking money action',
        party: `#${b.bookingNumber || id}${b.userId?.name ? ` · ${b.userId.name}` : ''}`,
        amount: num(b.finalAmount) ?? num(b.totalAmount),
        details: [['Payment', [b.paymentMethod, b.paymentStatus].filter(Boolean).join(' · ')], ['Booking status before', b.status]]
      };
    }
  }
];

const toRows = (list) => list
  .filter(([, value]) => value !== null && value !== undefined && value !== '')
  .map(([label, value, money]) => ({ label, value, ...(money ? { money: true } : {}) }));

/** Before the handler: details of the money record this call is about (or null). Never throws. */
const moneyBefore = async (req) => {
  try {
    const path = req.originalUrl.split('?')[0];
    for (const r of ROUTES) {
      const m = path.match(r.re);
      if (!m) continue;
      const info = await r.before(m.slice(1), req.body || {});
      if (!info) return null;
      return { route: r, params: m.slice(1), money: { title: info.title, party: info.party || '', amount: info.amount, details: toRows(info.details || []) } };
    }
  } catch (e) {
    console.error('[ActivityLog] money details failed:', e.message);
  }
  return null;
};

/** After the handler finished successfully: adds the balance after, where it applies. Never throws. */
const moneyAfter = async (hit) => {
  if (!hit) return null;
  try {
    if (hit.route.after) hit.money.details.push(...toRows(await hit.route.after(hit.params)));
  } catch (e) {
    console.error('[ActivityLog] money details (after) failed:', e.message);
  }
  return hit.money;
};

module.exports = { moneyBefore, moneyAfter };
