const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const CallPlan = require('../../models/CallPlan');
const CrmActivity = require('../../models/CrmActivity');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Zone = require('../../models/Zone');
const IvrNumber = require('../../models/IvrNumber');
const Settings = require('../../models/Settings');
const { getAdminZoneScope, getCityOnlyFilter, getVendorQueryFilter, addScope } = require('../../utils/adminFilterHelper');
const crmHistory = require('../../utils/crmHistory');
const people = require('./crmPeopleController');
const { usableNumber } = require('./ivrController');

/**
 * Today's Calls (Admin > User Management > Today's Calls).
 *
 * The admin uploads a sheet of who to ring and on what day. A Type column says whether each row is a
 * user or a vendor, so the two are kept on two separate lists. Rows dated today open on today's list;
 * rows dated later wait for their day and show under "Other days". Once a call is marked done it leaves
 * today's list for good, and the person's record (and the CRM log) says when they were rung.
 *
 * Who may see a row is decided by the row: the Super Admin assigns calls to IVR numbers, and a zone
 * admin sees the calls assigned to the numbers of their zone (plus ones they uploaded themselves).
 * A call assigned to no number is seen by the Super Admin only.
 */

const TYPES = ['user', 'vendor'];
const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lower = (v) => String(v ?? '').trim().toLowerCase();
const pad = (n) => String(n).padStart(2, '0');

const { normalizePhone, phoneVariants } = people._internals;
const { configured: callProviderConfigured, initiateMaskedCall } = require('../../services/callMaskingService');

// ── days ─────────────────────────────────────────────────────────────────────
// Doormeets runs in India, so "today" is today in India whatever time zone the server is set to.

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const istKey = (d) => IST_DAY.format(d);
const todayKey = () => istKey(new Date());

/** The key itself when it is a real calendar day (no 31 February), else ''. */
const validKey = (key) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? key : '';
};

const shiftKey = (key, days) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Midnight at the start of that day in India, as a real instant. */
const dateOfKey = (key) => new Date(`${key}T00:00:00+05:30`);

/**
 * 'YYYY-MM-DD' for whatever a sheet cell held: a typed 02/11/2026, an ISO date, or a real spreadsheet
 * date (which arrives as an ISO string at midnight UTC and means that very day).
 */
const dayKeyOf = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : istKey(value);
  const text = String(value).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
  if (m) return validKey(`${m[1]}-${m[2]}-${m[3]}`);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text); // 02/11/2026, the Indian way round
  if (m) return validKey(`${m[3]}-${pad(m[2])}-${pad(m[1])}`);
  const d = new Date(text); // "2 Nov 2026"
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ── who a row is about, and who may see it ───────────────────────────────────

/** Joins each planned call to its user or vendor, and works out their zones and IVR number now. */
const personStages = (type) => {
  const both = !TYPES.includes(type);
  return [
    ...(both || type === 'user' ? [{ $lookup: { from: 'users', localField: 'subjectId', foreignField: '_id', as: 'u' } }] : []),
    ...(both || type === 'vendor' ? [{ $lookup: { from: 'vendors', localField: 'subjectId', foreignField: '_id', as: 'v' } }] : []),
    {
      $addFields: {
        person: {
          $cond: [
            { $eq: ['$subjectType', 'vendor'] },
            { $arrayElemAt: [both || type === 'vendor' ? '$v' : [], 0] },
            { $arrayElemAt: [both || type === 'user' ? '$u' : [], 0] }
          ]
        }
      }
    },
    { $match: { person: { $ne: null }, 'person.isDeleted': { $ne: true } } },
    {
      $addFields: {
        // a vendor serves the zones on their record; a user belongs to the zone an admin gave them
        zoneIds: {
          $cond: [
            { $eq: ['$subjectType', 'vendor'] },
            { $setDifference: [{ $setUnion: [{ $ifNull: ['$person.zoneIds', []] }, ['$person.zoneId']] }, [null]] },
            { $setDifference: [['$person.crm.zoneId'], [null]] }
          ]
        },
        // the number this call was assigned to (the call itself is the only source of truth)
        agentId: '$ivrAgentId'
      }
    },
    { $lookup: { from: 'ivrnumbers', localField: 'agentId', foreignField: '_id', as: 'agentDoc' } },
    // a number can work in several zones: its zoneIds, plus the legacy single zoneId
    { $addFields: { ivrZoneIds: { $let: {
      vars: { a: { $arrayElemAt: ['$agentDoc', 0] } },
      in: { $setUnion: [{ $ifNull: ['$$a.zoneIds', []] }, [{ $ifNull: ['$$a.zoneId', null] }]] }
    } } } },
    { $project: { u: 0, v: 0 } }
  ];
};

/**
 * What this account may read. The Super Admin sees every call. A zone admin sees only the calls the
 * Super Admin assigned to an IVR number of their zone, plus the calls they uploaded themselves.
 * A call assigned to no number is the Super Admin's alone.
 */
const scopeStages = async (req) => {
  const scope = await getAdminZoneScope(req.user || {});
  if (scope.isSuperAdmin) return [];
  const mine = (scope.zoneIds || []).map((z) => new mongoose.Types.ObjectId(String(z)));
  if (!mine.length) return [{ $match: { _id: null } }];
  return [{ $match: { $or: [{ ivrZoneIds: { $in: mine } }, { zoneId: { $in: mine } }] } }];
};

/** The planned call, but only if this account may see it. */
const visibleEntry = async (req, id) => {
  const oid = OID(id);
  if (!oid) return null;
  const hit = await CallPlan.aggregate([
    { $match: { _id: oid } },
    ...personStages(),
    ...(await scopeStages(req)),
    { $project: { _id: 1 } }
  ]);
  return hit.length ? CallPlan.findById(oid) : null;
};

// ── the list for one day ─────────────────────────────────────────────────────

const rowStages = [
  {
    $addFields: {
      svcIds: {
        $cond: [
          { $eq: ['$subjectType', 'vendor'] },
          {
            $filter: {
              input: {
                $map: {
                  input: { $ifNull: ['$person.categories', []] }, as: 'c',
                  in: { $convert: { input: '$$c', to: 'objectId', onError: null, onNull: null } }
                }
              },
              as: 'x', cond: { $ne: ['$$x', null] }
            }
          },
          { $ifNull: ['$person.crm.serviceRequirements', []] }
        ]
      }
    }
  },
  { $lookup: { from: 'zones', localField: 'zoneIds', foreignField: '_id', as: 'zoneDocs' } },
  { $lookup: { from: 'categories', localField: 'svcIds', foreignField: '_id', as: 'serviceDocs' } },
  { $lookup: {
    from: CrmActivity.collection.name,
    let: { personId: '$person._id', personType: '$subjectType' },
    pipeline: [
      { $match: { kind: 'call', $expr: { $or: [
        { $and: [{ $eq: ['$$personType', 'user'] }, { $eq: ['$userId', '$$personId'] }] },
        { $and: [{ $eq: ['$$personType', 'vendor'] }, { $eq: ['$vendorId', '$$personId'] }] }
      ] } } },
      { $sort: { calledAt: -1, createdAt: -1 } }, { $limit: 1 },
      { $project: { _id: 1, calledAt: 1, createdAt: 1, adminName: 1, changes: 1 } }
    ], as: 'lastCallActivity'
  } },
  { $lookup: {
    from: CrmActivity.collection.name,
    let: { personId: '$person._id', personType: '$subjectType' },
    pipeline: [
      { $match: { kind: 'call', $expr: { $or: [
        { $and: [{ $eq: ['$$personType', 'user'] }, { $eq: ['$userId', '$$personId'] }] },
        { $and: [{ $eq: ['$$personType', 'vendor'] }, { $eq: ['$vendorId', '$$personId'] }] }
      ] } } },
      { $count: 'n' }
    ], as: 'callCountDocs'
  } },
  {
    $project: {
      subjectType: 1, dayKey: 1, status: 1, note: 1, doneAt: 1, source: 1,
      lastCallActivity: 1, callCountDocs: 1,
      person: {
        _id: 1, name: 1, businessName: 1, phone: 1, alternatePhone: 1, approvalStatus: 1,
        crm: { altPhone: 1, note: 1, lastContactedAt: 1, followUpDate: 1, leadSource: 1 }
      },
      zoneDocs: { _id: 1, name: 1 },
      serviceDocs: { _id: 1, title: 1 },
      agentDoc: { _id: 1, name: 1, number: 1, zoneId: 1, zoneIds: 1 }
    }
  }
];

const shapeEntry = (r) => ({
  _id: r._id,
  type: r.subjectType,
  status: r.status,
  note: r.note || '',
  doneAt: r.doneAt,
  source: r.source,
    lastCall: (r.lastCallActivity || [])[0] || null,
  callCount: (r.callCountDocs || [])[0]?.n || 0,
  zones: (r.zoneDocs || []).map((z) => z.name),
  agent: (r.agentDoc || [])[0] ? { _id: r.agentDoc[0]._id, name: r.agentDoc[0].name, number: r.agentDoc[0].number, zoneId: r.agentDoc[0].zoneId, zoneIds: r.agentDoc[0].zoneIds } : null,
  person: {
    _id: r.person._id,
    name: r.person.name,
    businessName: r.person.businessName || '',
    phone: r.person.phone,
    altPhone: r.person.alternatePhone || r.person.crm?.altPhone || '',
    note: r.person.crm?.note || '',
    crm: { altPhone: r.person.alternatePhone || r.person.crm?.altPhone || '', leadSource: r.person.crm?.leadSource || null },
    approvalStatus: r.person.approvalStatus || '',
    lastContactedAt: r.person.crm?.lastContactedAt || null,
    followUpDate: r.person.crm?.followUpDate || null,
    lastCallNote: r.person.crm?.note || ''
  },
  services: r.serviceDocs || []
});

/** GET /api/admin/crm/call-plan?type=user|vendor&date=YYYY-MM-DD&status=pending */
const listPlan = async (req, res) => {
  try {
    const type = TYPES.includes(req.query.type) ? req.query.type : 'user';
    const dayKey = validKey(req.query.date || '') || todayKey();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const scope = await scopeStages(req);

    // everything below shares this: that day, that kind of person, what this account may see
    const base = [{ $match: { dayKey, subjectType: type } }, ...personStages(type), ...scope];
    const extra = [];
    if (req.query.ivrAgentId === 'none') extra.push({ $match: { agentId: null } });
    else if (OID(req.query.ivrAgentId)) extra.push({ $match: { agentId: OID(req.query.ivrAgentId) } });
    if (OID(req.query.zoneId)) extra.push({ $match: { zoneIds: OID(req.query.zoneId) } });
    const scoped = [...base, ...extra];

    const filters = [];
    if (['pending', 'done', 'skipped'].includes(req.query.status)) filters.push({ $match: { status: req.query.status } });
    const search = clean(req.query.search, 80);
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      const digits = search.replace(/\D/g, '');
      const phoneRe = digits.length >= 3 ? new RegExp(escapeRegex(digits.length > 10 ? digits.slice(-10) : digits)) : re;
      filters.push({ $match: { $or: [{ 'person.name': re }, { 'person.businessName': re }, { 'person.phone': phoneRe }] } });
    }

    const [rows, totals, mix] = await Promise.all([
      CallPlan.aggregate([
        ...scoped, ...filters,
        // Not-yet-called first (pending, then skipped), already-called at the very bottom —
        // plain alphabetical on `status` put 'done' before 'pending' ('d' < 'p'), which buried
        // the ones still needing a call under the ones already handled. Oldest-planned-first
        // within each group, same as before.
        { $addFields: { statusOrder: { $switch: { branches: [
          { case: { $eq: ['$status', 'pending'] }, then: 1 },
          { case: { $eq: ['$status', 'skipped'] }, then: 2 }
        ], default: 3 } } } },
        { $sort: { statusOrder: 1, createdAt: 1 } },
        {
          $facet: {
            rows: [{ $skip: (page - 1) * limit }, { $limit: limit }, ...rowStages],
            total: [{ $count: 'n' }]
          }
        }
      ]).allowDiskUse(true),
      // the counters ignore the state and search filters, so "Called" still counts while "To call" is shown
      CallPlan.aggregate([
        ...scoped,
        {
          $facet: {
            counts: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
            byZone: [
              { $match: { status: 'pending' } },
              { $unwind: { path: '$zoneIds', preserveNullAndEmptyArrays: true } },
              { $group: { _id: '$zoneIds', n: { $sum: 1 } } },
              { $lookup: { from: 'zones', localField: '_id', foreignField: '_id', as: 'z' } },
              { $project: { _id: 0, zone: { $ifNull: [{ $arrayElemAt: ['$z.name', 0] }, 'No zone'] }, n: 1 } },
              { $sort: { n: -1 } }
            ]
          }
        }
      ]),
      // how many are still to call for each kind, so the Users / Vendors tabs can show it
      CallPlan.aggregate([
        { $match: { dayKey, status: 'pending' } },
        ...personStages(), ...scope,
        { $group: { _id: '$subjectType', n: { $sum: 1 } } }
      ])
    ]);

    const facet = rows[0] || {};
    const total = facet.total?.[0]?.n || 0;
    const counts = Object.fromEntries((totals[0]?.counts || []).map((c) => [c._id, c.n]));
    const typeCounts = Object.fromEntries(mix.map((m) => [m._id, m.n]));

    res.json({
      success: true,
      type,
      date: dayKey,
      isToday: dayKey === todayKey(),
      summary: { pending: counts.pending || 0, done: counts.done || 0, skipped: counts.skipped || 0 },
      byZone: totals[0]?.byZone || [],
      typeCounts: { user: typeCounts.user || 0, vendor: typeCounts.vendor || 0 },
      data: (facet.rows || []).map(shapeEntry),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
    });
  } catch (error) {
    console.error('[CallPlan] listPlan error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the call plan' });
  }
};

/** GET /api/admin/crm/call-plan/summary — still to call today, for the badge on the Users / Vendors pages */
const planSummary = async (req, res) => {
  try {
    const dayKey = todayKey();
    const rows = await CallPlan.aggregate([
      { $match: { dayKey, status: 'pending' } },
      ...personStages(), ...(await scopeStages(req)),
      { $group: { _id: '$subjectType', n: { $sum: 1 } } }
    ]);
    const by = Object.fromEntries(rows.map((r) => [r._id, r.n]));
    res.json({ success: true, date: dayKey, data: { user: by.user || 0, vendor: by.vendor || 0, total: (by.user || 0) + (by.vendor || 0) } });
  } catch (error) {
    console.error('[CallPlan] planSummary error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the count' });
  }
};

/** GET /api/admin/crm/call-plan/days?type= — the other days: what is coming up, and what was missed */
const planDays = async (req, res) => {
  try {
    const type = TYPES.includes(req.query.type) ? req.query.type : 'user';
    const today = todayKey();
    const rows = await CallPlan.aggregate([
      { $match: { subjectType: type, dayKey: { $gte: shiftKey(today, -45), $lte: shiftKey(today, 90) } } },
      ...personStages(type), ...(await scopeStages(req)),
      {
        $group: {
          _id: '$dayKey',
          total: { $sum: 1 },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);
    const day = (r) => ({ date: r._id, total: r.total, pending: r.pending, done: r.done });
    res.json({
      success: true,
      today,
      // every date that has calls, today included: "how many calls on which day"
      schedule: rows.map(day),
      upcoming: rows.filter((r) => r._id > today).map(day),
      // earlier days that still have calls nobody made
      overdue: rows.filter((r) => r._id < today && r.pending > 0).map(day).reverse()
    });
  } catch (error) {
    console.error('[CallPlan] planDays error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the days' });
  }
};

// ── assigning calls to an IVR number ─────────────────────────────────────────

/** POST /api/admin/crm/call-plan/assign  { ids: [callId], ivrId: id | null } */
const assignCalls = async (req, res) => {
  try {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(OID).filter(Boolean);
    if (!ids.length) return res.status(400).json({ success: false, message: 'Tick at least one call.' });
    if (ids.length > 2000) return res.status(400).json({ success: false, message: 'Tick at most 2000 calls at a time.' });

    const ivrId = req.body.ivrId ? OID(req.body.ivrId) : null;
    if (req.body.ivrId && !ivrId) return res.status(400).json({ success: false, message: 'Pick an agent number.' });
    let ivr = null;
    if (ivrId) {
      const r = await usableNumber(req, ivrId);
      if (r.error) return res.status(r.error[0]).json({ success: false, message: r.error[1] });
      ivr = r.ivr;
    }

    // only calls this account can see may be moved
    const visible = await CallPlan.aggregate([
      { $match: { _id: { $in: ids } } },
      ...personStages(), ...(await scopeStages(req)),
      { $project: { _id: 1 } }
    ]);
    if (!visible.length) return res.status(404).json({ success: false, message: 'None of those calls are on your list.' });

    await CallPlan.updateMany({ _id: { $in: visible.map((v) => v._id) } }, { $set: { ivrAgentId: ivrId } });
    const skipped = ids.length - visible.length;
    res.json({
      success: true,
      message: ivr
        ? `${visible.length} call(s) assigned to ${ivr.name}.${skipped ? ` ${skipped} skipped (not on your list).` : ''}`
        : `${visible.length} call(s) are unassigned.`,
      data: { assigned: visible.length, skipped }
    });
  } catch (error) {
    console.error('[CallPlan] assignCalls error:', error);
    res.status(500).json({ success: false, message: 'Could not assign the calls. Please try again.' });
  }
};

// ── marking a call done ──────────────────────────────────────────────────────

/** PUT /api/admin/crm/call-plan/:id  { status, note, nextCallDate } */
const updateEntry = async (req, res) => {
  try {
    const entry = await visibleEntry(req, req.params.id);
    if (!entry) return res.status(404).json({ success: false, message: 'Not on your list' });

    const was = entry.status;
    if (req.body.status !== undefined) {
      if (!['pending', 'done', 'skipped'].includes(req.body.status)) {
        return res.status(400).json({ success: false, message: 'That is not a valid state.' });
      }
      entry.status = req.body.status;
      entry.doneAt = req.body.status === 'pending' ? null : new Date();
      entry.doneBy = req.body.status === 'pending' ? null : (req.user?._id || req.user?.id || null);
    }
    if (req.body.note !== undefined) entry.note = clean(req.body.note, 2000);

    let nextKey = '';
    if (req.body.nextCallDate) {
      nextKey = validKey(String(req.body.nextCallDate).slice(0, 10));
      if (!nextKey) return res.status(400).json({ success: false, message: 'The next call date is not valid.' });
    }
    await entry.save();

    // marking it done is a call: the person's own record and their history both say so
    // alreadyLogged: the support form just saved this call (and logged it), so only the list state changes here
    if (entry.status === 'done' && was !== 'done' && req.body.alreadyLogged !== true) {
      const isVendor = entry.subjectType === 'vendor';
      const Subject = isVendor ? Vendor : User;
      const adminId = req.user?._id || req.user?.id || null;
      const when = entry.doneAt || new Date();

      const before = await Subject.findById(entry.subjectId).select('crm').lean();
      const set = { 'crm.lastContactedAt': when, 'crm.lastContactedBy': adminId };
      // saved the way the support form saves a date (midnight UTC of that day), so it reads as the same day everywhere
      if (nextKey) set['crm.followUpDate'] = new Date(`${nextKey}T00:00:00Z`);
      await Subject.updateOne({ _id: entry.subjectId }, { $set: set });

      const changes = nextKey
        ? await crmHistory.diff(before || {}, { crm: { followUpDate: set['crm.followUpDate'] } }, isVendor ? crmHistory.VENDOR_FIELDS : crmHistory.FIELDS)
        : [];
      if (entry.note) changes.push({ field: 'callPlan.note', label: 'Call outcome', from: '', to: entry.note });
      await crmHistory.record({
        ...(isVendor ? { vendorId: entry.subjectId } : { userId: entry.subjectId }),
        admin: req.user,
        kind: 'call',
        calledAt: when,
        changes
      });
    }

    res.json({ success: true, message: 'Saved.' });
  } catch (error) {
    console.error('[CallPlan] updateEntry error:', error);
    res.status(500).json({ success: false, message: 'Could not save. Please try again.' });
  }
};

/** POST /api/admin/crm/call-plan/:id/call — ring the assigned agent, then the listed person. */
const initiatePlanCall = async (req, res) => {
  try {
    const entry = await visibleEntry(req, req.params.id);
    if (!entry) return res.status(404).json({ success: false, message: 'This call is not on your list.' });
    if (entry.status !== 'pending') return res.status(409).json({ success: false, message: 'This call is no longer pending.' });
    if (!entry.ivrAgentId) return res.status(409).json({ success: false, message: 'Assign an IVR agent to this call first.' });
    if (!callProviderConfigured()) return res.status(503).json({ success: false, message: 'BulkSMSPlans calling is not configured on the server.' });

    const Subject = entry.subjectType === 'vendor' ? Vendor : User;
    const [agent, subject, settings] = await Promise.all([
      IvrNumber.findById(entry.ivrAgentId).select('number name isActive').lean(),
      Subject.findById(entry.subjectId).select('phone').lean(),
      Settings.findOne({ type: 'global' }).select('numberMaskingIvrNumber').lean()
    ]);
    if (!agent || agent.isActive === false) return res.status(409).json({ success: false, message: 'The assigned IVR agent is unavailable. Assign an active agent first.' });
    if (!subject?.phone) return res.status(409).json({ success: false, message: 'This person does not have a valid phone number.' });

    const result = await initiateMaskedCall({
      settings,
      customerPhone: subject.phone,
      professionalPhone: agent.number,
      firstDial: 'agent'
    });
    return res.json({
      success: true,
      initiated: true,
      message: `Call started. ${agent.name} should answer first; the receiver will be connected after that.`,
      providerCallId: result.providerCallId
    });
  } catch (error) {
    console.error('[CallPlan] initiatePlanCall error:', error.message);
    const status = error.code === 'MASKING_NOT_CONFIGURED' || error.code === 'MASKING_IVR_NOT_CONFIGURED' ? 503 : 502;
    return res.status(status).json({ success: false, code: error.code || 'CALL_PROVIDER_ERROR', message: error.message || 'Could not start the call.' });
  }
};

// ── the Excel upload ─────────────────────────────────────────────────────────

const COLUMNS = [
  { key: 'phone', aliases: ['phone', 'phone number', 'phone no', 'phone num', 'mobile', 'mobile number', 'mobile no', 'mobile num', 'mob', 'mob no', 'number', 'no', 'contact', 'contact number', 'contact no', 'cell', 'cell number', 'whatsapp', 'whatsapp number', 'whatsapp no', 'customer phone', 'customer number', 'customer mobile', 'user phone', 'user number', 'user mobile', 'vendor phone', 'vendor number', 'vendor mobile'] },
  { key: 'name', aliases: ['name', 'full name', 'customer name', 'user name', 'vendor name', 'person'] },
  { key: 'date', aliases: ['date', 'call date', 'call on', 'calling date', 'day'] },
  { key: 'ivr', aliases: ['ivr', 'ivr number', 'agent', 'agent number', 'assigned to', 'caller'] },
  { key: 'zone', aliases: ['zone', 'city', 'area'] },
  { key: 'note', aliases: ['note', 'notes', 'remark', 'remarks', 'comment'] }
];
const headerKey = (text) => {
  const t = String(text ?? '').toLowerCase().replace(/[*_.:()#-]/g, ' ').replace(/\s+/g, ' ').trim();
  return COLUMNS.find((c) => c.aliases.includes(t))?.key || null;
};

const cellText = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (value.text) return String(value.text);
    if (value.result !== undefined) return String(value.result);
    if (Array.isArray(value.richText)) return value.richText.map((p) => p.text).join('');
    return '';
  }
  return String(value);
};

const parseCsv = (text) => {
  const rows = [];
  let row = []; let cell = ''; let quoted = false;
  const body = text.replace(/^﻿/, '');
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') { if (body[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; } else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(cell); cell = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
      continue;
    }
    cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
};

const MAX_ROWS = 5000;

const readSheet = async (file) => {
  const isCsv = /\.csv$/i.test(file.originalname || '') || file.mimetype === 'text/csv';
  let grid;
  if (isCsv) {
    grid = parseCsv(file.buffer.toString('utf8'));
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const sheet = wb.worksheets[0];
    if (!sheet) throw new Error('The file has no sheet in it.');
    grid = [];
    sheet.eachRow({ includeEmpty: false }, (r) => {
      const values = [];
      r.eachCell({ includeEmpty: true }, (c, i) => { values[i - 1] = cellText(c.value); });
      if (values.some((v) => String(v ?? '').trim() !== '')) grid.push(values);
    });
  }
  if (!grid.length) throw new Error('The file is empty.');

  // the headings are normally on the first row, but a sheet may start with a title or blank lines: look at the first 10
  let headerAt = grid.slice(0, 10).findIndex((r) => r.map(headerKey).includes('phone'));
  if (headerAt < 0) {
    const seen = (grid[0] || []).map((h) => String(h ?? '').trim()).filter(Boolean).slice(0, 8).join(', ');
    throw new Error(`The sheet needs a "Phone" column. Download the sample file and use its headings.${seen ? ` Headings found in your file: ${seen}.` : ''}`);
  }
  const header = grid[headerAt].map(headerKey);
  const rows = grid.slice(headerAt + 1, headerAt + 1 + MAX_ROWS).map((cells, i) => {
    const row = { _line: headerAt + i + 2 };
    header.forEach((key, col) => { if (key) row[key] = String(cells[col] ?? '').trim(); });
    return row;
  });
  return { rows, ignored: grid[headerAt].filter((_, i) => !header[i]).map((h) => String(h).trim()).filter(Boolean), truncated: grid.length - headerAt - 1 > MAX_ROWS };
};

/** Reads one sheet and says, row by row, what would happen. Writes nothing. */
const planSheet = async (req, sheet, options) => {
  const { fallbackDay, defaultType, createMissing } = options;
  const scope = await getAdminZoneScope(req.user);
  const mine = scope.isSuperAdmin ? null : new Set((scope.zoneIds || []).map(String));
  const defaultZone = !scope.isSuperAdmin && (scope.zoneIds || []).length === 1 ? String(scope.zoneIds[0]) : '';

  const [zones, agents] = await Promise.all([
    Zone.find().select('name').lean(),
    IvrNumber.find({ isActive: { $ne: false } }).select('name number zoneId zoneIds').lean()
  ]);
  const agentZones = (a) => [...new Set([...(a.zoneIds || []), a.zoneId].filter(Boolean).map(String))];
  const zoneByName = new Map(zones.map((z) => [lower(z.name), z]));
  const agentByNumber = new Map(agents.map((a) => [a.number, a]));
  const agentByName = new Map(agents.map((a) => [lower(a.name), a]));

  // the whole sheet is for one list: the tab it was uploaded from (Users or Vendors)
  const kindOf = () => defaultType;
  const phones = sheet.rows.map((r) => normalizePhone(r.phone)).filter(Boolean);
  const userPhones = defaultType === 'user' ? phones : [];
  const vendorPhones = defaultType === 'vendor' ? phones : [];

  const [userDocs, vendorDocs] = await Promise.all([
    userPhones.length
      ? User.find(addScope({ phone: { $in: userPhones.flatMap(phoneVariants) }, isDeleted: { $ne: true } }, await getCityOnlyFilter(req.user)))
        .select('name phone crm.zoneId crm.ivrAgentId').lean()
      : [],
    vendorPhones.length
      ? Vendor.find(addScope({ phone: { $in: vendorPhones.flatMap(phoneVariants) }, isDeleted: { $ne: true } }, await getVendorQueryFilter(req.user)))
        .select('name businessName phone zoneId zoneIds crm.ivrAgentId').lean()
      : []
  ]);
  const users = new Map(userDocs.map((d) => [normalizePhone(d.phone), d]));
  const vendors = new Map(vendorDocs.map((d) => [normalizePhone(d.phone), d]));

  const seen = new Map();
  const newByPhone = new Map(); // a new person who is on several days of the sheet is made once

  return sheet.rows.map((row) => {
    const problems = [];
    const kind = kindOf(row);

    const phone = normalizePhone(row.phone);
    if (!row.phone) problems.push('no phone number');
    else if (!phone) problems.push(`"${String(row.phone).trim()}" is not a 10-digit mobile number`);

    let dayKey = fallbackDay;
    if (row.date) {
      dayKey = dayKeyOf(row.date);
      if (!dayKey) problems.push(`"${row.date}" is not a date (use DD/MM/YYYY)`);
    }

    const key = `${kind}|${phone}|${dayKey}`;
    if (phone && dayKey) {
      if (seen.has(key)) problems.push(`the same ${kind} is already on ${dayKey} at line ${seen.get(key)}`);
      else seen.set(key, row._line);
    }

    // the zone the sheet asked for
    let sheetZone = '';
    if (row.zone) {
      const z = zoneByName.get(lower(row.zone));
      if (!z) problems.push(`zone "${row.zone}" does not exist`);
      else if (mine && !mine.has(String(z._id))) problems.push(`you do not manage the zone "${row.zone}"`);
      else sheetZone = String(z._id);
    }

    const plan = {
      line: row._line, kind, phone, dayKey, problems,
      name: clean(row.name, 80), note: clean(row.note, 2000),
      subject: null, newPerson: false, setZone: '', zoneIds: [],
      agent: null,       // the IVR number the call is given: the sheet's, else the person's default
      sheetAgent: null   // the same number, as kept on the row (empty = unassigned)
    };
    if (!phone) return { ...plan, action: 'skip' };

    if (kind === 'vendor') {
      const vendor = vendors.get(phone);
      if (!vendor) {
        problems.push(mine
          ? 'no vendor with this number in your zones (vendors register in the app)'
          : 'no vendor with this number has signed up yet (vendors register in the app)');
      } else {
        plan.subject = vendor;
        plan.name = vendor.businessName || vendor.name;
        plan.zoneIds = [...new Set([...(vendor.zoneIds || []), vendor.zoneId].filter(Boolean).map(String))];
        if (mine && !plan.zoneIds.some((z) => mine.has(z))) problems.push('this vendor is not in a zone you manage');
      }
    } else {
      const user = users.get(phone);
      if (user) {
        plan.subject = user;
        plan.name = user.name;
        const have = user.crm?.zoneId ? String(user.crm.zoneId) : '';
        const zone = have || sheetZone || defaultZone;
        if (!have && zone) plan.setZone = zone; // a person with no zone is put in the one the sheet / admin gave
        plan.zoneIds = zone ? [zone] : [];
        if (mine && !zone) problems.push('this person has no zone — add a Zone column');
        else if (mine && !mine.has(zone)) problems.push('this person is not in a zone you manage');
      } else if (!createMissing) {
        problems.push('nobody with this number is on your Users list');
      } else if (!plan.name) {
        problems.push('not on your Users list, and no name to add them with');
      } else {
        const zone = sheetZone || defaultZone;
        if (mine && !zone) problems.push('a new person needs a zone — add a Zone column');
        const made = newByPhone.get(phone) || { phone, name: plan.name, zone };
        newByPhone.set(phone, made);
        plan.newPerson = true;
        plan.newRef = made;
        plan.zoneIds = zone ? [zone] : [];
      }
    }

    if (row.ivr) {
      const agent = agentByNumber.get(normalizePhone(row.ivr)) || agentByName.get(lower(row.ivr)) || null;
      if (!agent) problems.push(`no agent number called "${row.ivr}"`);
      else if (mine && !agentZones(agent).some((z) => mine.has(z))) problems.push(`you do not manage the zone of "${row.ivr}"`);
      else { plan.agent = agent; plan.sheetAgent = agent; }
    } else if (plan.subject?.crm?.ivrAgentId) {
      // the person's default number is copied onto the call when it is planned
      const def = agents.find((a) => String(a._id) === String(plan.subject.crm.ivrAgentId)) || null;
      if (def && (!mine || agentZones(def).some((z) => mine.has(z)))) { plan.agent = def; plan.sheetAgent = def; }
    }

    return { ...plan, action: problems.length ? 'skip' : 'plan' };
  });
};

/** POST /api/admin/crm/call-plan/import?mode=preview|commit   (multipart: file, defaultType, createMissing) */
const importPlan = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose an Excel (.xlsx) or CSV file first.' });
    const commit = String(req.query.mode) === 'commit';
    const options = {
      fallbackDay: validKey(req.body?.defaultDate || '') || todayKey(),
      defaultType: TYPES.includes(req.body?.defaultType) ? req.body.defaultType : 'user',
      createMissing: String(req.body?.createMissing ?? 'true') !== 'false'
    };

    let sheet;
    try { sheet = await readSheet(req.file); }
    catch (err) { return res.status(400).json({ success: false, message: err.message }); }
    if (!sheet.rows.length) return res.status(400).json({ success: false, message: 'The file has headings but no rows.' });

    const plans = await planSheet(req, sheet, options);
    const good = plans.filter((p) => p.action === 'plan');
    const today = todayKey();
    const newPeople = [...new Map(good.filter((p) => p.newPerson).map((p) => [p.phone, p])).values()];

    const summary = {
      rows: plans.length,
      plan: good.length,
      skip: plans.length - good.length,
      today: good.filter((p) => p.dayKey === today).length,
      user: good.filter((p) => p.kind === 'user').length,
      vendor: good.filter((p) => p.kind === 'vendor').length,
      newPeople: newPeople.length,
      // planned calls whose person has no zone: a zone admin will not see these, only the Super Admin
      noZone: good.filter((p) => !p.zoneIds.length).length,
      byDate: Object.entries(good.reduce((acc, p) => { acc[p.dayKey] = (acc[p.dayKey] || 0) + 1; return acc; }, {}))
        .sort(([a], [b]) => a.localeCompare(b)).map(([date, n]) => ({ date, n })),
      ignoredColumns: sheet.ignored,
      truncated: sheet.truncated
    };
    const preview = plans.slice(0, 50).map((p) => ({
      line: p.line, type: p.kind, name: p.name, phone: p.phone, date: p.dayKey,
      agent: p.agent?.name || '', action: p.action, newPerson: p.newPerson, problems: p.problems
    }));
    const problemRows = plans.filter((p) => p.problems.length).slice(0, 200)
      .map((p) => ({ line: p.line, name: p.name, phone: p.phone, problems: p.problems }));

    if (!commit) return res.json({ success: true, mode: 'preview', data: { summary, preview, problemRows } });

    // ── commit ──
    const adminId = req.user?._id || req.user?.id || null;
    const history = [];
    const adminName = req.user?.name || '';

    // 1. people who were not on the list yet
    const made = new Map();
    for (const p of newPeople) {
      try {
        const user = await User.create({
          name: p.name, phone: p.phone, role: 'user', isActive: true, isPhoneVerified: true,
          referralCode: await people._internals.generateUniqueReferralCode(),
          crm: { zoneId: p.newRef?.zone || null, source: 'import', addedBy: adminId }
        });
        made.set(p.phone, user);
        history.push({ userId: user._id, adminId, adminName, kind: 'created', changes: await crmHistory.diff({}, user.toObject()) });
      } catch (err) {
        if (err?.code === 11000) {
          // the number was taken between the preview and now: use the person who is there
          const existing = await User.findOne({ phone: { $in: phoneVariants(p.phone) } }).select('_id');
          if (existing) made.set(p.phone, existing);
        } else {
          console.error('[CallPlan] could not add a new person:', err.message);
        }
      }
    }

    // 2. people already on the list who had no zone get the one the sheet gave
    for (const p of good.filter((x) => x.setZone && x.subject && x.kind === 'user')) {
      const before = await User.findById(p.subject._id).select('crm.zoneId').lean();
      if (before?.crm?.zoneId) continue;
      await User.updateOne({ _id: p.subject._id }, { $set: { 'crm.zoneId': p.setZone, 'crm.zoneSource': 'manual' } });
      history.push({
        userId: p.subject._id, adminId, adminName, kind: 'imported',
        changes: await crmHistory.diff(before || {}, { crm: { zoneId: p.setZone } })
      });
    }

    // 3. the planned calls
    const ops = [];
    let skippedAtCommit = 0;
    const adminScope = await getAdminZoneScope(req.user);
    good.forEach((p) => {
      // the zone this call is for, when a zone admin plans it (the Super Admin's rows carry none)
      const mineZone = !adminScope.isSuperAdmin
        ? ((p.zoneIds || []).find((z) => (adminScope.zoneIds || []).map(String).includes(String(z))) || null)
        : null;
      const subjectId = p.kind === 'vendor' ? p.subject?._id : (p.subject?._id || made.get(p.phone)?._id);
      if (!subjectId) { skippedAtCommit += 1; return; }
      ops.push({
        updateOne: {
          filter: { subjectType: p.kind, subjectId, dayKey: p.dayKey },
          update: {
            $set: {
              callDate: dateOfKey(p.dayKey),
              source: 'import',
              // the number in the sheet (or the person's default) is put on the call; none = Super Admin assigns later
              ...(p.sheetAgent ? { ivrAgentId: p.sheetAgent._id } : {}),
              // a zone admin's own upload stays visible to them even before it is assigned to a number
              ...(mineZone ? { zoneId: mineZone } : {}),
              ...(p.note ? { note: p.note } : {})
            },
            $setOnInsert: { subjectType: p.kind, subjectId, dayKey: p.dayKey, status: 'pending', createdBy: adminId }
          },
          upsert: true
        }
      });
    });

    let added = 0;
    let refreshed = 0;
    if (ops.length) {
      const r = await CallPlan.bulkWrite(ops, { ordered: false });
      added = r.upsertedCount || 0;
      refreshed = r.modifiedCount || 0;
    }
    await crmHistory.recordMany(history);

    res.json({
      success: true,
      mode: 'commit',
      message: `${added} call(s) planned, ${refreshed} updated, ${summary.skip + skippedAtCommit} skipped${made.size ? `, ${made.size} new person(s) added` : ''}.`,
      data: { summary: { ...summary, added, refreshed, created: made.size } }
    });
  } catch (error) {
    console.error('[CallPlan] importPlan error:', error);
    res.status(500).json({ success: false, message: 'Could not read the file. Please check it and try again.' });
  }
};

/** GET /api/admin/crm/call-plan/template */
const downloadTemplate = async (req, res) => {
  try {
    const [agents, zones] = await Promise.all([
      IvrNumber.find({ isActive: { $ne: false } }).select('name number').lean(),
      Zone.find().select('name').sort({ name: 1 }).lean()
    ]);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Doormeets Admin';
    const sheet = wb.addWorksheet('Call plan');
    sheet.columns = [
      { header: 'Phone*', key: 'phone' }, { header: 'Name', key: 'name' },
      { header: 'Date*', key: 'date' }, { header: 'Zone', key: 'zone' }, { header: 'Agent Number', key: 'ivr' },
      { header: 'Note', key: 'note' }
    ];
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
    sheet.columns.forEach((c, i) => { c.width = [16, 22, 14, 16, 18, 40][i]; });
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    const dmy = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;
    const today = todayKey();
    const ivr = agents[0]?.number || '';
    const zone = zones[0]?.name || 'Indore';
    const vendorSheet = req.query.type === 'vendor';
    sheet.addRow({ phone: '9876543210', name: vendorSheet ? 'Sunita Electricals' : 'Ramesh Sharma', date: dmy(today), zone, ivr, note: 'Ring before noon' });
    sheet.addRow({ phone: '9123456780', name: vendorSheet ? 'Anil Services' : 'Anil Gupta', date: dmy(shiftKey(today, 1)), zone, ivr: '', note: '' });
    [2, 3].forEach((r) => { sheet.getRow(r).font = { italic: true, color: { argb: 'FF9CA3AF' } }; });

    const help = wb.addWorksheet('How to fill');
    help.columns = [{ header: 'Column', key: 'c' }, { header: 'What to write', key: 'w' }];
    help.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    help.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
    help.columns.forEach((c, i) => { c.width = [26, 96][i]; });
    [
      ['Which list?', vendorSheet ? 'This file is for VENDORS: upload it from the Vendors tab of Today\'s Calls.' : 'This file is for USERS: upload it from the Users tab of Today\'s Calls. Vendors have their own file on the Vendors tab.'],
      ['Phone*', '10-digit mobile number. +91 and spaces are fine.'],
      ['Name', 'Needed only for a NEW user (a number not on your Users list yet): they are added with this name. Ignored otherwise.'],
      ['Date*', 'DD/MM/YYYY (or a real Excel date) — the day to ring them. Today\'s date goes on today\'s list, any other date waits for that day.'],
      ['Zone', `Needed for a new user, or a user with no zone yet. One of: ${zones.map((z) => z.name).join(', ') || '(no zones yet)'}`],
      ['Agent Number', agents.length ? `Optional. One of: ${agents.map((a) => `${a.name} (${a.number})`).join(', ')}. Empty = the Super Admin assigns it later on Today's Calls.` : 'Optional. Add an IVR number first, or leave this empty and assign on Today\'s Calls.'],
      ['Note', 'Anything the caller should know.'],
      ['', ''],
      ['Vendors', 'On the Vendors tab: vendors register in the app, so a vendor is never created from this sheet: the number must belong to a vendor who has already signed up.'],
      ['Already planned?', 'The same person on the same day is updated, not added twice.'],
      ['Row limit', `${MAX_ROWS} rows per file.`]
    ].forEach(([c, w]) => help.addRow({ c, w }));
    help.getColumn('w').alignment = { wrapText: true, vertical: 'top' };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="doormeets-${req.query.type === 'vendor' ? 'vendor' : 'user'}-call-plan.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('[CallPlan] downloadTemplate error:', error);
    res.status(500).json({ success: false, message: 'Could not build the sample file' });
  }
};

module.exports = { listPlan, planSummary, planDays, assignCalls, updateEntry, initiatePlanCall, importPlan, downloadTemplate, _internals: { dayKeyOf, todayKey, shiftKey, dateOfKey, personStages, scopeStages } };
