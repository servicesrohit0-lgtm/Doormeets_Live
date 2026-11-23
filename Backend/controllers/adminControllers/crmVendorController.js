const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const Vendor = require('../../models/Vendor');
const CrmActivity = require('../../models/CrmActivity');
const { getVendorQueryFilter, addScope } = require('../../utils/adminFilterHelper');
const crmHistory = require('../../utils/crmHistory');
const { closeOpenCalls } = require('../../utils/callPlanSync');
const people = require('./crmPeopleController');

const { normalizePhone, parseDate, clean, OID, oidList } = people._internals;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Customer-support lists for vendors (Admin > Vendor Management > Signup Vendors / Active Vendors).
 *
 * One vendor = one row in `vendors`. Which of the two lists they are in is worked out live from their
 * bookings, never stored, so it cannot go stale:
 *
 *   Signup Vendors — no booking of theirs has been completed yet (signed up, maybe approved, not yet working)
 *   Active Vendors — at least one booking of theirs is completed
 *
 * It is the same rule as Users / Customers. Who an admin may see is the same rule as every other
 * vendor screen (utils/adminFilterHelper.getVendorQueryFilter), so a zone admin never sees a vendor
 * that All Vendors would hide from them.
 */

// ── the one query both lists are built from ──────────────────────────────────

const SORTS = {
  recent: { createdAt: -1 },
  oldest: { createdAt: 1 },
  name: { name: 1 },
  followup: { noFollowUp: 1, 'crm.followUpDate': 1 },
  priority: { noPriority: 1, priorityOrder: 1, createdAt: -1 },
  contacted: { noContact: 1, 'crm.lastContactedAt': -1 },
  jobs: { 'stats.completed': -1, createdAt: -1 }
};

const buildMatch = async (req) => {
  const q = req.query;
  const match = { isDeleted: { $ne: true } };
  const and = [];

  const search = clean(q.search, 80);
  if (search) {
    const re = new RegExp(escapeRegex(search), 'i');
    const digits = search.replace(/\D/g, '');
    const phoneRe = digits.length >= 3 ? new RegExp(escapeRegex(digits.length > 10 ? digits.slice(-10) : digits)) : re;
    and.push({ $or: [{ name: re }, { businessName: re }, { email: re }, { 'crm.note': re }, { phone: phoneRe }, { alternatePhone: phoneRe }] });
  }
  if (q.isActive === 'true' || q.isActive === 'false') match.isActive = q.isActive === 'true';
  if (['pending', 'approved', 'rejected', 'suspended'].includes(q.approval)) match.approvalStatus = q.approval;

  if (OID(q.zoneId)) and.push({ $or: [{ zoneIds: OID(q.zoneId) }, { zoneId: OID(q.zoneId) }] });
  if (OID(q.priority)) match['crm.priority'] = OID(q.priority);
  if (q.tags) {
    const tags = oidList(q.tags);
    if (tags.length) match['crm.tags'] = { $in: tags };
  }
  // a vendor's services are category ids saved as text
  if (q.service) {
    const ids = oidList(q.service).map(String);
    if (ids.length) match.categories = { $in: ids };
  }
  if (q.ivr === 'none') match['crm.ivrAgentId'] = null;
  else if (OID(q.ivr)) match['crm.ivrAgentId'] = OID(q.ivr);

  const now = new Date();
  const startToday = new Date(now.toDateString());
  const endToday = new Date(now); endToday.setHours(23, 59, 59, 999);
  if (q.followUp === 'overdue') match['crm.followUpDate'] = { $ne: null, $lt: startToday };
  if (q.followUp === 'today') match['crm.followUpDate'] = { $gte: startToday, $lte: endToday };
  if (q.followUp === 'week') { const w = new Date(endToday); w.setDate(w.getDate() + 7); match['crm.followUpDate'] = { $gte: startToday, $lte: w }; }
  if (q.followUp === 'none') match['crm.followUpDate'] = null;

  if (q.called === 'never') match['crm.lastContactedAt'] = null;
  if (q.called === 'today') match['crm.lastContactedAt'] = { $gte: startToday, $lte: endToday };
  if (q.called === 'week') { const w = new Date(startToday); w.setDate(w.getDate() - 6); match['crm.lastContactedAt'] = { $gte: w, $lte: endToday }; }

  const from = parseDate(q.from);
  const to = parseDate(q.to);
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = from;
    if (to) { const end = new Date(to); end.setHours(23, 59, 59, 999); match.createdAt.$lte = end; }
  }

  if (and.length) match.$and = and;
  return addScope(match, await getVendorQueryFilter(req.user));
};

/** Booking totals per vendor: how many, how many finished, and the last one. */
const STATS_STAGES = [
  {
    $lookup: {
      from: 'bookings',
      let: { vid: '$_id' },
      pipeline: [
        { $match: { $expr: { $eq: ['$vendorId', '$$vid'] } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            lastAt: { $max: '$createdAt' }
          }
        }
      ],
      as: 'bk'
    }
  },
  { $addFields: { stats: { $ifNull: [{ $arrayElemAt: ['$bk', 0] }, { total: 0, completed: 0, lastAt: null }] } } }
];

/** The names the row shows: zones, services, tags, priority. */
const LABEL_STAGES = [
  {
    $addFields: {
      allZoneIds: { $setDifference: [{ $setUnion: [{ $ifNull: ['$zoneIds', []] }, ['$zoneId']] }, [null]] },
      catIds: {
        $filter: {
          input: {
            $map: {
              input: { $ifNull: ['$categories', []] }, as: 'c',
              in: { $convert: { input: '$$c', to: 'objectId', onError: null, onNull: null } }
            }
          },
          as: 'x', cond: { $ne: ['$$x', null] }
        }
      }
    }
  },
  { $lookup: { from: 'zones', localField: 'allZoneIds', foreignField: '_id', as: 'zoneDocs' } },
  { $lookup: { from: 'categories', localField: 'catIds', foreignField: '_id', as: 'serviceDocs' } },
  { $lookup: { from: 'crmtags', localField: 'crm.tags', foreignField: '_id', as: 'tagDocs' } },
  { $lookup: { from: 'crmtags', localField: 'crm.priority', foreignField: '_id', as: 'priorityDoc' } },
  { $lookup: { from: 'ivrnumbers', localField: 'crm.ivrAgentId', foreignField: '_id', as: 'ivrDoc' } },
  // the next call still to make for this vendor, and the IVR number it was assigned to
  {
    $lookup: {
      from: 'callplans', let: { id: '$_id' }, as: 'nextCall',
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$subjectId', '$$id'] }, { $eq: ['$subjectType', 'vendor'] }, { $eq: ['$status', 'pending'] }] } } },
        { $sort: { dayKey: 1 } }, { $limit: 1 },
        { $project: { dayKey: 1, ivrAgentId: 1 } }
      ]
    }
  },
  { $addFields: { callIvrId: { $arrayElemAt: ['$nextCall.ivrAgentId', 0] } } },
  { $lookup: { from: 'ivrnumbers', localField: 'callIvrId', foreignField: '_id', as: 'callIvr' } },
  {
    $project: {
      name: 1, businessName: 1, phone: 1, alternatePhone: 1, email: 1, approvalStatus: 1, isActive: 1, createdAt: 1,
      crm: 1, stats: 1,
      zoneDocs: { _id: 1, name: 1 },
      serviceDocs: { _id: 1, title: 1 },
      tagDocs: { _id: 1, name: 1, color: 1 },
      priorityDoc: { _id: 1, name: 1, color: 1, order: 1 },
      ivrDoc: { _id: 1, name: 1, number: 1 },
      callIvr: { _id: 1, name: 1, number: 1 },
      nextCall: { dayKey: 1 }
    }
  }
];

const shapeRow = (r) => ({
  _id: r._id,
  name: r.name,
  businessName: r.businessName || '',
  phone: r.phone,
  altPhone: r.alternatePhone || '',
  email: r.email || '',
  approvalStatus: r.approvalStatus,
  isActive: r.isActive !== false,
  createdAt: r.createdAt,
  zones: r.zoneDocs || [],
  services: r.serviceDocs || [],
  crm: {
    note: r.crm?.note || '',
    followUpDate: r.crm?.followUpDate || null,
    lastContactedAt: r.crm?.lastContactedAt || null,
    tags: r.tagDocs || [],
    priority: (r.priorityDoc || [])[0] || null,
    // the number the next pending call is assigned to (with its day), else the vendor's default number
    ivr: (r.callIvr || [])[0]
      ? { ...r.callIvr[0], date: r.nextCall?.[0]?.dayKey || null, kind: 'call' }
      : ((r.ivrDoc || [])[0] ? { ...r.ivrDoc[0], date: null, kind: 'default' } : null)
  },
  stats: {
    totalBookings: r.stats?.total || 0,
    completedBookings: r.stats?.completed || 0,
    lastBookingAt: r.stats?.lastAt || null
  }
});

const segmentMatch = (segment) => (segment === 'active'
  ? { 'stats.completed': { $gt: 0 } }
  : { 'stats.completed': { $lte: 0 } });

/** GET /api/admin/crm/vendors?segment=signups|active */
const listVendors = async (req, res) => {
  try {
    const segment = req.query.segment === 'active' ? 'active' : 'signups';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const sort = SORTS[req.query.sort] || SORTS.recent;

    const rows = await Vendor.aggregate([
      { $match: await buildMatch(req) },
      ...STATS_STAGES,
      { $match: segmentMatch(segment) },
      {
        $addFields: {
          noFollowUp: { $cond: [{ $ifNull: ['$crm.followUpDate', false] }, 0, 1] },
          noPriority: { $cond: [{ $ifNull: ['$crm.priority', false] }, 0, 1] },
          noContact: { $cond: [{ $ifNull: ['$crm.lastContactedAt', false] }, 0, 1] }
        }
      },
      ...(sort === SORTS.priority
        ? [{ $lookup: { from: 'crmtags', localField: 'crm.priority', foreignField: '_id', as: 'pr' } },
          { $addFields: { priorityOrder: { $ifNull: [{ $arrayElemAt: ['$pr.order', 0] }, 9999] } } }]
        : []),
      {
        $facet: {
          rows: [{ $sort: sort }, { $skip: (page - 1) * limit }, { $limit: limit }, ...LABEL_STAGES],
          total: [{ $count: 'n' }]
        }
      }
    ]).allowDiskUse(true);

    const total = rows[0]?.total?.[0]?.n || 0;
    res.json({
      success: true,
      data: (rows[0]?.rows || []).map(shapeRow),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
    });
  } catch (error) {
    console.error('[CRM vendors] listVendors error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the vendor list' });
  }
};

/** GET /api/admin/crm/vendors/stats — the two counters above the tabs */
const vendorStats = async (req, res) => {
  try {
    const rows = await Vendor.aggregate([
      { $match: await buildMatch(req) },
      ...STATS_STAGES,
      {
        $group: {
          _id: null,
          active: { $sum: { $cond: [{ $gt: ['$stats.completed', 0] }, 1, 0] } },
          signups: { $sum: { $cond: [{ $gt: ['$stats.completed', 0] }, 0, 1] } }
        }
      }
    ]);
    const r = rows[0] || { signups: 0, active: 0 };
    res.json({ success: true, data: { signups: r.signups, active: r.active } });
  } catch (error) {
    console.error('[CRM vendors] vendorStats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the counts' });
  }
};

// ── support details ──────────────────────────────────────────────────────────

/** The crm fields of a request body, ready to be written onto a vendor. */
const readFields = (body) => {
  const set = {};
  if (body.note !== undefined) set['crm.note'] = clean(body.note, 2000);
  if (body.followUpDate !== undefined) set['crm.followUpDate'] = parseDate(body.followUpDate);
  if (body.priority !== undefined) set['crm.priority'] = OID(body.priority);
  if (body.tags !== undefined) set['crm.tags'] = oidList(body.tags);
  if (body.lastContactedAt !== undefined) {
    const when = parseDate(body.lastContactedAt);
    set['crm.lastContactedAt'] = when && when <= new Date() ? when : (body.lastContactedAt ? undefined : null);
  }
  return set;
};

/** Shapes the flat $set keys ("crm.note") back into a record, to compare with the old one. */
const unflatten = (flat) => {
  const out = {};
  Object.entries(flat).forEach(([path, value]) => {
    const parts = path.split('.');
    let node = out;
    parts.slice(0, -1).forEach((k) => { node[k] = node[k] || {}; node = node[k]; });
    node[parts[parts.length - 1]] = value;
  });
  return out;
};

/** PUT /api/admin/crm/vendors/:id */
const updateVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const vendor = await Vendor.findById(id).select('name crm').lean();
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    const set = readFields(req.body);
    if (set['crm.lastContactedAt'] === undefined && req.body.lastContactedAt) {
      return res.status(400).json({ success: false, message: 'The call date is not valid, or is in the future.' });
    }
    if (set['crm.priority'] === null && req.body.priority) {
      return res.status(400).json({ success: false, message: 'That priority no longer exists.' });
    }
    if (req.body.lastContactedAt !== undefined) {
      set['crm.lastContactedBy'] = set['crm.lastContactedAt'] ? (req.user?._id || req.user?.id || null) : null;
    }

    await Vendor.updateOne({ _id: id }, { $set: set });

    const changes = await crmHistory.diff(vendor, unflatten(set), crmHistory.VENDOR_FIELDS);
    const calledNow = changes.find((c) => c.field === 'crm.lastContactedAt' && c.to);
    await crmHistory.record({
      vendorId: id,
      admin: req.user,
      kind: calledNow ? 'call' : 'updated',
      calledAt: calledNow ? set['crm.lastContactedAt'] : null,
      changes
    });
    if (calledNow) await closeOpenCalls('vendor', vendor._id, req.user, set['crm.lastContactedAt']);
    try { require('../../services/sheetSyncService').enqueueVendor(vendor._id); } catch (e) { /* the Google Sheet is optional */ }

    res.json({ success: true, message: 'Saved.' });
  } catch (error) {
    console.error('[CRM vendors] updateVendor error:', error);
    res.status(500).json({ success: false, message: 'Could not save. Please try again.' });
  }
};

/** POST /api/admin/crm/vendors/:id/contacted — support pressed Call */
const vendorContacted = async (req, res) => {
  try {
    const when = new Date();
    const set = { 'crm.lastContactedAt': when, 'crm.lastContactedBy': req.user?._id || req.user?.id || null };
    const note = clean(req.body?.note, 2000);
    if (note) set['crm.note'] = note;
    if (req.body?.followUpDate !== undefined) set['crm.followUpDate'] = parseDate(req.body.followUpDate);

    const before = await Vendor.findById(req.params.id).select('crm.note crm.followUpDate').lean();
    if (!before) return res.status(404).json({ success: false, message: 'Vendor not found' });
    await Vendor.updateOne({ _id: req.params.id }, { $set: set });

    const after = unflatten(set);
    delete after.crm.lastContactedBy;
    await crmHistory.record({
      vendorId: req.params.id,
      admin: req.user,
      kind: 'call',
      calledAt: when,
      changes: await crmHistory.diff(before, after, crmHistory.VENDOR_FIELDS)
    });
    await closeOpenCalls('vendor', req.params.id, req.user, when);
    res.json({ success: true, data: { lastContactedAt: when } });
  } catch (error) {
    console.error('[CRM vendors] vendorContacted error:', error);
    res.status(500).json({ success: false, message: 'Could not save the call' });
  }
};

/** GET /api/admin/crm/vendors/:id/history */
const vendorHistory = async (req, res) => {
  try {
    const rows = await CrmActivity.find({ vendorId: req.params.id }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({
      success: true,
      data: rows.map((r) => ({ _id: r._id, at: r.createdAt, kind: r.kind, calledAt: r.calledAt, by: r.adminName || 'Admin', changes: r.changes || [] }))
    });
  } catch (error) {
    console.error('[CRM vendors] vendorHistory error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the history' });
  }
};

// ── Excel download ───────────────────────────────────────────────────────────

/** GET /api/admin/crm/vendors/export?segment=... — the list as it is filtered on screen */
const exportVendors = async (req, res) => {
  try {
    const segment = req.query.segment === 'active' ? 'active' : 'signups';
    const rows = await Vendor.aggregate([
      { $match: await buildMatch(req) },
      ...STATS_STAGES,
      { $match: segmentMatch(segment) },
      { $sort: { createdAt: -1 } },
      { $limit: 20000 },
      ...LABEL_STAGES
    ]).allowDiskUse(true);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Doormeets Admin';
    const sheet = wb.addWorksheet(segment === 'active' ? 'Active vendors' : 'Signup vendors');
    sheet.columns = [
      { header: 'Name', key: 'name' }, { header: 'Business', key: 'business' }, { header: 'Phone', key: 'phone' },
      { header: 'Alternate Number', key: 'alt' }, { header: 'Email', key: 'email' }, { header: 'Zone', key: 'zone' },
      { header: 'Services', key: 'services' }, { header: 'Tags', key: 'tags' }, { header: 'Priority', key: 'priority' },
      { header: 'Next call', key: 'next' }, { header: 'Note', key: 'note' }, { header: 'Last called', key: 'called' },
      { header: 'Bookings', key: 'bookings' }, { header: 'Completed', key: 'completed' }, { header: 'Approval', key: 'approval' },
      { header: 'Status', key: 'status' }, { header: 'Joined', key: 'joined' }
    ];
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
    sheet.columns.forEach((c, i) => { c.width = [22, 22, 14, 16, 24, 18, 30, 22, 12, 14, 36, 18, 10, 11, 12, 10, 14][i] || 16; });
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN') : '');
    const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
    rows.map(shapeRow).forEach((v) => sheet.addRow({
      name: v.name, business: v.businessName, phone: v.phone, alt: v.altPhone, email: v.email,
      zone: v.zones.map((z) => z.name).join(', '), services: v.services.map((s) => s.title).join(', '),
      tags: v.crm.tags.map((t) => t.name).join(', '), priority: v.crm.priority?.name || '',
      next: date(v.crm.followUpDate), note: v.crm.note, called: dateTime(v.crm.lastContactedAt),
      bookings: v.stats.totalBookings, completed: v.stats.completedBookings, approval: v.approvalStatus,
      status: v.isActive ? 'Active' : 'Blocked', joined: date(v.createdAt)
    }));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="doormeets-${segment}-vendors-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('[CRM vendors] exportVendors error:', error);
    res.status(500).json({ success: false, message: 'Could not build the file' });
  }
};

module.exports = {
  listVendors, vendorStats, updateVendor, vendorContacted, vendorHistory, exportVendors,
  // shared with the call plan, so one definition of "who is a vendor" and "who may be seen"
  _internals: { STATS_STAGES, LABEL_STAGES, shapeRow, normalizePhone }
};
