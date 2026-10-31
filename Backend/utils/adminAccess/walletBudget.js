const mongoose = require('mongoose');
const AdminWalletUsage = require('../../models/AdminWalletUsage');

/**
 * Wallet limit of a role admin (Roles & Permissions, step 5).
 *
 * When a role puts "Wallet adjustments" under approval, its money limit is a budget: all wallet
 * adjustments of one admin (customer + vendor + shop owner, credits and debits) add up. While the
 * total stays within the limit they are done at once; a change bigger than what is left goes, in full,
 * to approval. The total counts over the role's period: overall (never resets), per day or per month
 * (Indian time).
 */
const PERIODS = ['overall', 'day', 'month'];
const PERIOD_LABEL = { overall: 'overall', day: 'per day', month: 'per month' };
const IST_MS = 5.5 * 3600 * 1000;

const periodOf = (role) => (PERIODS.includes(role?.walletLimitPeriod) ? role.walletLimitPeriod : 'overall');

// start of the current day / month in India, as a real Date
const periodStart = (period, now = new Date()) => {
  if (period === 'overall') return null;
  const ist = new Date(now.getTime() + IST_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = period === 'day' ? ist.getUTCDate() : 1;
  return new Date(Date.UTC(y, m, d) - IST_MS);
};

const nextReset = (period, now = new Date()) => {
  const start = periodStart(period, now);
  if (!start) return null;
  if (period === 'day') return new Date(start.getTime() + 24 * 3600 * 1000);
  const ist = new Date(start.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - IST_MS);
};

const appliesTo = (role) => !!(role && role.approvalEnabled && (role.approvalActions || []).includes('wallet'));

const round = (n) => Math.round(Number(n || 0) * 100) / 100;

/** { limit, used, left, period, periodLabel, resetsAt } for this admin, or null when the role has no wallet limit. */
const budgetFor = async (adminId, role, now = new Date()) => {
  if (!appliesTo(role)) return null;
  const period = periodOf(role);
  const start = periodStart(period, now);
  const match = { adminId: new mongoose.Types.ObjectId(String(adminId)) };
  if (start) match.createdAt = { $gte: start };
  const [row] = await AdminWalletUsage.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
  const limit = round(role.financialLimit);
  const used = round(row?.total);
  return { limit, used, left: round(Math.max(0, limit - used)), period, periodLabel: PERIOD_LABEL[period], resetsAt: nextReset(period, now) };
};

const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const limitText = (b) => `Your wallet limit is ${rs(b.limit)} ${b.periodLabel}: ${rs(b.used)} used, ${rs(b.left)} left`;

/** Counts an adjustment against the limit before it runs; undo with release() if it fails. */
const reserve = async ({ adminId, roleId, amount, title, req }) => {
  const row = await AdminWalletUsage.create({ adminId, roleId, amount: round(amount), title, method: req.method, path: req.originalUrl.split('?')[0] });
  return row._id;
};
const release = (id) => AdminWalletUsage.deleteOne({ _id: id }).catch((e) => console.error('[WalletLimit] release failed:', e.message));

module.exports = { PERIODS, PERIOD_LABEL, periodOf, periodStart, nextReset, appliesTo, budgetFor, limitText, reserve, release };
