/**
 * Google Sheet sync: every user and customer in one Google Sheet (for the Meta ads person), with a Type column
 * (User / Customer). When someone's first booking is completed their row flips to Customer on its own; the Sync
 * button on All Users / All Customers does it on demand, and "Push all" fills the sheet the first time.
 *
 * The sheet is written through a small Google Apps Script web app that lives inside the sheet (no Google Cloud key
 * needed): see Backend/docs/google-sheet-sync.gs. Two settings, both on the server only:
 *   SHEET_SYNC_URL     the web app URL of that script
 *   SHEET_SYNC_SECRET  a long random password, the same one written in the script
 * Without them the sync is simply off (nothing is sent, nothing breaks).
 */
const axios = require('axios');
const mongoose = require('mongoose');

// Tags is the last column on purpose: the sheet that already exists keeps every other column where it is
const HEADERS = ['Name', 'Phone', 'Email', 'Zone', 'Type', 'Joined on', 'Customer since', 'Last updated', 'Tags'];
// the vendors go to their own tab ("Vendors") of the same sheet; no documents, Aadhaar, PAN or bank details are ever sent
const VENDOR_TAB = 'Vendors';
const VENDOR_HEADERS = ['Name', 'Phone', 'Business name', 'Email', 'City', 'Zone', 'Profession', 'Status', 'Joined on', 'Last updated', 'Tags'];
const STATUS_LABEL = { pending: 'Signup only', under_review: 'Under review', training_pending: 'Under review', training_completed: 'Under review', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended', training_failed: 'Training failed' };
const BATCH = 300;
const QUEUE_DELAY_MS = 5000;

const isConfigured = () => !!(process.env.SHEET_SYNC_URL && process.env.SHEET_SYNC_SECRET);
// Vendors can have a sheet of their own (SHEET_SYNC_VENDORS_URL, + optional SHEET_SYNC_VENDORS_SECRET, else the same secret).
// Without it they go to the "Vendors" tab of the main sheet.
const vendorsOwnSheet = () => !!process.env.SHEET_SYNC_VENDORS_URL && !!(process.env.SHEET_SYNC_VENDORS_SECRET || process.env.SHEET_SYNC_SECRET);
const vendorsConfigured = () => vendorsOwnSheet() || isConfigured();
const ist = (d) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).replace(',', '') : '');
const istDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }) : '');

let lastPush = { at: null, rows: 0, error: null };

/** one sheet row per person: [Name, Phone, Email, Zone, Type, Joined on, Customer since, Last updated] */
const tagNames = (tags) => (tags || []).filter((t) => t && t.kind === 'tag' && t.name).map((t) => t.name).sort((a, b) => a.localeCompare(b)).join(', ');
const toRow = (u, firstCompletedAt, zoneName) => [
  u.name || '',
  String(u.phone || ''),
  u.email || '',
  zoneName || '',
  firstCompletedAt ? 'Customer' : 'User',
  istDay(u.createdAt),
  firstCompletedAt ? istDay(firstCompletedAt) : '',
  ist(new Date()),
  tagNames(u.crm?.tags)
];

/** load the people (with their first completed booking and zone name) for these ids, or everyone */
const loadRows = async (ids) => {
  const User = require('../models/User');
  const Booking = require('../models/Booking');
  require('../models/Zone'); require('../models/CrmTag'); // registered for the populates
  const match = { isDeleted: { $ne: true }, role: { $ne: 'admin' }, phone: { $exists: true, $ne: '' } };
  if (ids) match._id = { $in: ids.map((i) => new mongoose.Types.ObjectId(String(i))) };
  const users = await User.find(match).select('name phone email createdAt crm.zoneId crm.tags').populate('crm.zoneId', 'name').populate('crm.tags', 'name kind').lean();
  if (!users.length) return [];
  const firsts = await Booking.aggregate([
    { $match: { userId: { $in: users.map((u) => u._id) }, status: 'completed' } },
    { $group: { _id: '$userId', at: { $min: { $ifNull: ['$completedAt', '$updatedAt'] } } } }
  ]);
  const firstBy = new Map(firsts.map((f) => [String(f._id), f.at]));
  return users.map((u) => toRow(u, firstBy.get(String(u._id)), u.crm?.zoneId?.name));
};

const post = async (payload, vendors = false) => {
  const own = vendors && vendorsOwnSheet();
  const url = own ? process.env.SHEET_SYNC_VENDORS_URL : process.env.SHEET_SYNC_URL;
  const secret = own ? (process.env.SHEET_SYNC_VENDORS_SECRET || process.env.SHEET_SYNC_SECRET) : process.env.SHEET_SYNC_SECRET;
  const res = await axios.post(url, { secret, headers: HEADERS, ...payload }, {
    timeout: 90000, maxRedirects: 5, headers: { 'Content-Type': 'text/plain;charset=utf-8' }
  });
  const body = typeof res.data === 'string' ? (() => { try { return JSON.parse(res.data); } catch { return { ok: false, error: 'Bad reply from the sheet script' }; } })() : res.data;
  if (!body?.ok) throw new Error(body?.error || 'The sheet script refused the request');
  return body;
};

/** write these rows (matched by phone: an existing row is updated, a new one is added); tab = a tab other than the first */
const pushRows = async (rows, tab, headers) => {
  let written = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const part = rows.slice(i, i + BATCH);
    // vendors: their own sheet (its first tab), or the "Vendors" tab of the main sheet
    if (tab) await post({ action: 'upsert', rows: part, headers, ...(vendorsOwnSheet() ? { sheetName: 'Vendors' } : { tab }) }, true);
    else await post({ action: 'upsert', rows: part, sheetName: 'Users' });
    written += part.length;
  }
  return written;
};

/** Sync some people now. Resolves { rows }. Throws if the sheet is not set up or refuses. */
const syncUsers = async (ids) => {
  if (!isConfigured()) throw new Error('The Google Sheet is not connected yet (SHEET_SYNC_URL / SHEET_SYNC_SECRET not set on the server).');
  const rows = await loadRows(ids);
  const n = await pushRows(rows);
  lastPush = { at: new Date(), rows: n, error: null };
  return { rows: n };
};

/** Fill the sheet with everyone (first time, or to rebuild it) */
const pushAll = () => syncUsers(null);

// ── automatic sync: people are queued for a few seconds so a burst of sign-ups is one call ──
const queue = new Set();
let timer = null;
const enqueue = (userId) => {
  if (!isConfigured() || !userId) return;
  queue.add(String(userId));
  if (timer) return;
  timer = setTimeout(async () => {
    const ids = [...queue]; queue.clear(); timer = null;
    try { await syncUsers(ids); } catch (e) { lastPush = { at: new Date(), rows: 0, error: e.message }; console.warn('[sheet-sync] automatic sync failed:', e.message); }
  }, QUEUE_DELAY_MS);
  if (timer.unref) timer.unref();
};

// ── vendors ──
const vendorRow = (v) => [
  v.name || '',
  String(v.phone || ''),
  v.businessName || '',
  v.email || '',
  v.address?.city || '',
  (v.zoneIds && v.zoneIds[0]?.name) || v.zoneId?.name || '',
  (v.professions || []).map((p) => p && p.name).filter(Boolean).join(', '),
  // a partner who finished and submitted the registration is waiting for review, not just "signed up"
  (v.approvalStatus === 'pending' && v.registration?.completedAt) ? 'Under review' : (STATUS_LABEL[v.approvalStatus] || v.approvalStatus || ''),
  istDay(v.createdAt),
  ist(new Date()),
  tagNames(v.crm?.tags)
];
const loadVendorRows = async (ids) => {
  const Vendor = require('../models/Vendor');
  require('../models/Zone'); require('../models/Profession'); require('../models/CrmTag');
  const match = { isDeleted: { $ne: true }, phone: { $exists: true, $ne: '' } };
  if (ids) match._id = { $in: ids.map((i) => new mongoose.Types.ObjectId(String(i))) };
  const vendors = await Vendor.find(match).select('name phone businessName email address.city approvalStatus createdAt zoneId zoneIds professions crm.tags registration.completedAt')
    .populate('zoneId', 'name').populate('zoneIds', 'name').populate('professions', 'name').populate('crm.tags', 'name kind').lean();
  return vendors.map(vendorRow);
};
/** Sync some vendors (or all, ids = null) to the "Vendors" tab */
const syncVendors = async (ids) => {
  if (!vendorsConfigured()) throw new Error('The vendors Google Sheet is not connected yet (SHEET_SYNC_VENDORS_URL, or SHEET_SYNC_URL / SHEET_SYNC_SECRET, not set on the server).');
  const n = await pushRows(await loadVendorRows(ids), VENDOR_TAB, VENDOR_HEADERS);
  lastPush = { at: new Date(), rows: n, error: null };
  return { rows: n };
};
const pushAllVendors = () => syncVendors(null);
const vQueue = new Set();
let vTimer = null;
const enqueueVendor = (vendorId) => {
  if (!vendorsConfigured() || !vendorId) return;
  vQueue.add(String(vendorId));
  if (vTimer) return;
  vTimer = setTimeout(async () => {
    const ids = [...vQueue]; vQueue.clear(); vTimer = null;
    try { await syncVendors(ids); } catch (e) { lastPush = { at: new Date(), rows: 0, error: e.message }; console.warn('[sheet-sync] automatic vendor sync failed:', e.message); }
  }, QUEUE_DELAY_MS);
  if (vTimer.unref) vTimer.unref();
};

const status = () => ({ configured: isConfigured(), vendorsConfigured: vendorsConfigured(), vendorsOwnSheet: vendorsOwnSheet(), lastSyncAt: lastPush.at, lastRows: lastPush.rows, lastError: lastPush.error });

module.exports = { isConfigured, syncUsers, pushAll, enqueue, syncVendors, pushAllVendors, enqueueVendor, status, HEADERS, VENDOR_HEADERS, _toRow: toRow, _vendorRow: vendorRow };
