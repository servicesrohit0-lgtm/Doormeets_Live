const mongoose = require('mongoose');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Booking = require('../../models/Booking');
const CallPlan = require('../../models/CallPlan');
const Zone = require('../../models/Zone');
const Category = require('../../models/Category');
const SubCategory = require('../../models/SubCategory');
const CrmTag = require('../../models/CrmTag');
const { getCityOnlyFilter, getVendorQueryFilter, addScope, getAdminZoneScope } = require('../../utils/adminFilterHelper');
const crmHistory = require('../../utils/crmHistory');
const { closeOpenCalls } = require('../../utils/callPlanSync');
const CrmActivity = require('../../models/CrmActivity');

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const callDayKey = (date) => date ? IST_DAY.format(new Date(date)) : '';

/**
 * Customer-support lists (Admin > User Management > All Users / All Customers).
 *
 * One person = one row in `users`. Which of the two lists they appear in is worked out live from their
 * bookings, never stored, so it can never go stale:
 *
 *   All Users     — nobody has finished a job for them yet (no booking, or none completed)
 *   All Customers — at least one booking of theirs is completed
 *
 * Everything support needs for a call (number, alternate number, note, tags, priority, zone, what they
 * asked for) lives in `user.crm`. People added here by hand or through the Excel import are ordinary
 * user records, so when they later install the app and sign in with the same number it is the same
 * person, and they move to All Customers by themselves once their first job is done.
 */

const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const oidList = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map(OID).filter(Boolean);
const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 10 digits, with any +91 / 0 / spaces / dashes thrown away. '' when it is not a usable number. */
const normalizePhone = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  const ten = digits.length > 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : '';
};
/** The same number can sit in the database in a few shapes; match them all. */
const phoneVariants = (ten) => [ten, `91${ten}`, `+91${ten}`, `0${ten}`];

const parseDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  // dd/mm/yyyy and dd-mm-yyyy, which is what Indian spreadsheets usually hold
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const d = dmy ? new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])) : new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
};

// ── the one query both lists are built from ──────────────────────────────────

const SORTS = {
  recent: { createdAt: -1 },
  oldest: { createdAt: 1 },
  name: { name: 1 },
  followup: { noFollowUp: 1, 'crm.followUpDate': 1 },
  priority: { noPriority: 1, priorityOrder: 1, createdAt: -1 },
  contacted: { noContact: 1, 'crm.lastContactedAt': -1 },
  bookings: { 'stats.completed': -1, createdAt: -1 },
  spent: { 'stats.spent': -1 }
};

/** The query every person on the page must match: the admin's zone, plus whatever they filtered by. */
const buildMatch = async (req) => {
  const q = req.query;
  const match = { isDeleted: { $ne: true }, role: { $ne: 'admin' } };

  const search = clean(q.search, 80);
  if (search) {
    const re = new RegExp(escapeRegex(search), 'i');
    const or = [{ name: re }, { email: re }, { 'crm.note': re }];
    // Numbers are saved as plain 10 digits, but support types them as they have them written down:
    // "+91 98765 43210", "098765-43210". Match on the digits alone so all of those find the person.
    const digits = search.replace(/\D/g, '');
    if (digits.length >= 3) {
      const phoneRe = new RegExp(escapeRegex(digits.length > 10 ? digits.slice(-10) : digits));
      or.push({ phone: phoneRe }, { 'crm.altPhone': phoneRe });
    } else {
      or.push({ phone: re }, { 'crm.altPhone': re });
    }
    // kept inside $and so a service filter or the zone scope can never replace it
    match.$and = [...(match.$and || []), { $or: or }];
  }
  if (q.isActive === 'true' || q.isActive === 'false') match.isActive = q.isActive === 'true';
  if (q.source && ['app', 'admin', 'import'].includes(q.source)) match['crm.source'] = q.source;
  // 'none' = no zone yet (GPS never resolved one and no admin has assigned one by hand) — lets
  // the super admin find exactly who still needs a manual zone.
  if (q.zoneId === 'none') match['crm.zoneId'] = null;
  else if (OID(q.zoneId)) match['crm.zoneId'] = OID(q.zoneId);
  if (OID(q.priority)) match['crm.priority'] = OID(q.priority);
  if (OID(q.leadSource)) match['crm.leadSource'] = OID(q.leadSource);
  if (q.tags) {
    const tags = oidList(q.tags);
    if (tags.length) match['crm.tags'] = { $in: tags };
  }
  if (q.service) {
    const services = oidList(q.service);
    // the dropdown lists categories and the services inside them, so match either side
    if (services.length) {
      match.$and = [...(match.$and || []), {
        $or: [{ 'crm.serviceRequirements': { $in: services } }, { 'crm.subServiceRequirements': { $in: services } }]
      }];
    }
  }

  // follow-up buckets, used by support to plan the day
  const now = new Date();
  const endOfToday = new Date(now); endOfToday.setHours(23, 59, 59, 999);
  if (q.followUp === 'overdue') match['crm.followUpDate'] = { $ne: null, $lt: new Date(now.toDateString()) };
  if (q.followUp === 'today') match['crm.followUpDate'] = { $gte: new Date(now.toDateString()), $lte: endOfToday };
  if (q.followUp === 'week') {
    const week = new Date(endOfToday); week.setDate(week.getDate() + 7);
    match['crm.followUpDate'] = { $gte: new Date(now.toDateString()), $lte: week };
  }
  if (q.followUp === 'none') match['crm.followUpDate'] = null;
  if (q.neverContacted === 'true' || q.called === 'never') match['crm.lastContactedAt'] = null;
  if (q.called === 'today') match['crm.lastContactedAt'] = { $gte: new Date(now.toDateString()), $lte: endOfToday };
  if (q.called === 'week') {
    const weekAgo = new Date(now.toDateString());
    weekAgo.setDate(weekAgo.getDate() - 6);
    match['crm.lastContactedAt'] = { $gte: weekAgo, $lte: endOfToday };
  }

  // joined / added on
  const from = parseDate(q.from);
  const to = parseDate(q.to);
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = from;
    if (to) { const end = new Date(to); end.setHours(23, 59, 59, 999); match.createdAt.$lte = end; }
  }

  // the admin only ever sees their own zones
  return addScope(match, await getCityOnlyFilter(req.user));
};

/** Booking totals per person, and the tag / zone / service names the row shows. */
const STATS_STAGES = [
  {
    $lookup: {
      from: 'bookings',
      let: { uid: '$_id' },
      pipeline: [
        { $match: { $expr: { $eq: ['$userId', '$$uid'] } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            spent: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, { $ifNull: ['$finalAmount', '$totalAmount'] }, 0] } },
            lastAt: { $max: '$createdAt' }
          }
        }
      ],
      as: 'bk'
    }
  },
  {
    $addFields: {
      stats: {
        $ifNull: [{ $arrayElemAt: ['$bk', 0] }, { total: 0, completed: 0, spent: 0, lastAt: null }]
      }
    }
  }
];

const LABEL_STAGES = [
  { $lookup: { from: 'crmtags', localField: 'crm.tags', foreignField: '_id', as: 'tagDocs' } },
  { $lookup: { from: 'crmtags', localField: 'crm.priority', foreignField: '_id', as: 'priorityDoc' } },
  { $lookup: { from: 'crmtags', localField: 'crm.leadSource', foreignField: '_id', as: 'sourceDoc' } },
  { $lookup: { from: 'zones', localField: 'crm.zoneId', foreignField: '_id', as: 'zoneDoc' } },
  { $lookup: { from: 'categories', localField: 'crm.serviceRequirements', foreignField: '_id', as: 'serviceDocs' } },
  { $lookup: { from: 'subcategories', localField: 'crm.subServiceRequirements', foreignField: '_id', as: 'subServiceDocs' } },
  // the next call still to make for this person, and the IVR number it was assigned to
  {
    $lookup: {
      from: 'callplans', let: { id: '$_id' }, as: 'nextCall',
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$subjectId', '$$id'] }, { $eq: ['$subjectType', 'user'] }, { $eq: ['$status', 'pending'] }] } } },
        { $sort: { dayKey: 1 } }, { $limit: 1 },
        { $project: { dayKey: 1, ivrAgentId: 1 } }
      ]
    }
  },
  { $addFields: { callIvrId: { $arrayElemAt: ['$nextCall.ivrAgentId', 0] } } },
  { $lookup: { from: 'ivrnumbers', localField: 'callIvrId', foreignField: '_id', as: 'callIvr' } },
  { $lookup: { from: 'ivrnumbers', localField: 'crm.ivrAgentId', foreignField: '_id', as: 'defaultIvr' } },
  {
    $project: {
      nextCall: { dayKey: 1 }, callIvr: { _id: 1, name: 1, number: 1 }, defaultIvr: { _id: 1, name: 1, number: 1 },
      name: 1, phone: 1, email: 1, isActive: 1, createdAt: 1, loyaltyPoints: 1, addresses: 1, wallet: 1,
      crm: 1, stats: 1,
      tagDocs: { _id: 1, name: 1, color: 1 },
      priorityDoc: { _id: 1, name: 1, color: 1, order: 1 },
      sourceDoc: { _id: 1, name: 1, color: 1 },
      zoneDoc: { _id: 1, name: 1 },
      serviceDocs: { _id: 1, title: 1 },
      subServiceDocs: { _id: 1, title: 1, categoryId: 1 }
    }
  }
];

const exportState = (crm) => {
  if (!crm?.exportedAt) return 'new';
  return crm.changedAt && new Date(crm.changedAt) > new Date(crm.exportedAt) ? 'changed' : 'shared';
};
// the people who go in a "Latest info" export: never exported, or changed after they were
const LATEST_STAGE = { $match: { $expr: { $or: [
  { $eq: [{ $ifNull: ['$crm.exportedAt', null] }, null] },
  { $gt: [{ $ifNull: ['$crm.changedAt', null] }, '$crm.exportedAt'] }
] } } };

const shapeRow = (r) => ({
  _id: r._id,
  name: r.name,
  phone: r.phone,
  email: r.email,
  isActive: r.isActive,
  createdAt: r.createdAt,
  loyaltyPoints: r.loyaltyPoints,
  addresses: r.addresses,
  wallet: r.wallet,
  crm: {
    altPhone: r.crm?.altPhone || '',
    note: r.crm?.note || '',
    followUpDate: r.crm?.followUpDate || null,
    source: r.crm?.source || 'app',
    lastContactedAt: r.crm?.lastContactedAt || null,
    // for the "Latest info" export: new (never exported) / changed (edited after the last export) / shared (up to date)
    exportState: exportState(r.crm),
    tags: r.tagDocs || [],
    priority: (r.priorityDoc || [])[0] || null,
    leadSource: (r.sourceDoc || [])[0] || null,
    zone: (r.zoneDoc || [])[0] || null,
    // 'auto' = set from the customer's own GPS; 'manual' = an admin picked it by hand — shown so
    // the super admin can tell a system-assigned zone from one they or support set themselves.
    zoneSource: r.crm?.zoneId ? (r.crm?.zoneSource || 'manual') : null,
    // the number the next pending call is assigned to (with its day), else the person's default number
    ivr: (r.callIvr || [])[0]
      ? { ...r.callIvr[0], date: r.nextCall?.[0]?.dayKey || null, kind: 'call' }
      : ((r.defaultIvr || [])[0] ? { ...r.defaultIvr[0], date: null, kind: 'default' } : null),
    serviceRequirements: r.serviceDocs || [],
    subServiceRequirements: r.subServiceDocs || []
  },
  stats: {
    totalBookings: r.stats?.total || 0,
    completedBookings: r.stats?.completed || 0,
    totalSpent: Math.round((r.stats?.spent || 0) * 100) / 100,
    lastBookingAt: r.stats?.lastAt || null
  }
});

/** GET /api/admin/crm/people?segment=users|customers */
const listPeople = async (req, res) => {
  try {
    const segment = req.query.segment === 'customers' ? 'customers' : 'users';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const sort = SORTS[req.query.sort] || SORTS.recent;

    const match = await buildMatch(req);
    const segmentMatch = segment === 'customers'
      ? { 'stats.completed': { $gt: 0 } }
      : { 'stats.completed': { $lte: 0 } };

    const rows = await User.aggregate([
      { $match: match },
      ...STATS_STAGES,
      { $match: segmentMatch },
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
    const shaped = (rows[0]?.rows || []).map(shapeRow);

    // who each user is assigned to: the agent number, its zone admin and the zone(s) it works in
    const lineIds = [...new Set((rows[0]?.rows || []).map((r) => r.crm?.ivrAgentId).filter(Boolean).map(String))];
    if (lineIds.length) {
      const lines = await require('../../models/IvrNumber').find({ _id: { $in: lineIds } })
        .select('name number zoneId zoneIds adminId').populate('adminId', 'name').populate('zoneIds', 'name').populate('zoneId', 'name').lean();
      const byId = new Map(lines.map((l) => [String(l._id), l]));
      (rows[0]?.rows || []).forEach((r, i) => {
        const l = r.crm?.ivrAgentId && byId.get(String(r.crm.ivrAgentId));
        if (!l) return;
        const zones = ((l.zoneIds || []).length ? l.zoneIds : (l.zoneId ? [l.zoneId] : [])).map((z) => z && z.name).filter(Boolean);
        shaped[i].crm.assigned = { line: l.name, number: l.number, admin: l.adminId?.name || '', zones };
      });
    }
    res.json({
      success: true,
      data: shaped,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
    });
  } catch (error) {
    console.error('[CRM] listPeople error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the list' });
  }
};

/** GET /api/admin/crm/people/stats — the two counters above the tabs */
const peopleStats = async (req, res) => {
  try {
    const match = await buildMatch(req);
    const rows = await User.aggregate([
      { $match: match },
      ...STATS_STAGES,
      {
        $group: {
          _id: null,
          customers: { $sum: { $cond: [{ $gt: ['$stats.completed', 0] }, 1, 0] } },
          users: { $sum: { $cond: [{ $gt: ['$stats.completed', 0] }, 0, 1] } }
        }
      }
    ]);
    const r = rows[0] || { users: 0, customers: 0 };
    res.json({ success: true, data: { users: r.users, customers: r.customers } });
  } catch (error) {
    console.error('[CRM] peopleStats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the counts' });
  }
};

// ── create / update ──────────────────────────────────────────────────────────

const generateUniqueReferralCode = async () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `DM-${Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0')}`;
    if (!await User.exists({ referralCode: code })) return code;
  }
  throw new Error('Unable to generate a unique referral code');
};

/** The crm fields of a request body, ready to be written onto a user. */
const readCrmFields = async (body, adminId) => {
  const crm = {};
  if (body.altPhone !== undefined) crm['crm.altPhone'] = normalizePhone(body.altPhone) || clean(body.altPhone, 20);
  if (body.note !== undefined) crm['crm.note'] = clean(body.note, 2000);
  if (body.followUpDate !== undefined) crm['crm.followUpDate'] = parseDate(body.followUpDate);
  if (body.callOutcome !== undefined) crm['crm.callOutcome'] = clean(body.callOutcome, 40);
  if (body.nextAction !== undefined) crm['crm.nextAction'] = String(body.nextAction ?? '').trim().slice(0, 500);
  if (body.otherService !== undefined) crm['crm.otherService'] = clean(body.otherService, 120);
  // An admin picking the zone by hand here always wins over the app's own GPS auto-detection.
  if (body.zoneId !== undefined) { crm['crm.zoneId'] = OID(body.zoneId); crm['crm.zoneSource'] = 'manual'; }
  if (body.priority !== undefined) crm['crm.priority'] = OID(body.priority);
  if (body.leadSource !== undefined) crm['crm.leadSource'] = OID(body.leadSource);
  if (body.tags !== undefined) crm['crm.tags'] = oidList(body.tags);
  if (body.serviceRequirements !== undefined) crm['crm.serviceRequirements'] = oidList(body.serviceRequirements);
  if (body.subServiceRequirements !== undefined) crm['crm.subServiceRequirements'] = oidList(body.subServiceRequirements);
  // "Call done" in the form: the admin sets when support actually spoke to them, or clears it
  if (body.lastContactedAt !== undefined) {
    const when = parseDate(body.lastContactedAt);
    crm['crm.lastContactedAt'] = when && when <= new Date() ? when : (body.lastContactedAt ? undefined : null);
  }
  if (adminId) crm['crm.addedBy'] = adminId;
  return crm;
};

/** The chosen zone must be one the admin manages, and the services must belong to that zone. */
const validateZoneAndServices = async (req, zoneId, serviceIds, subIds, crm) => {
  if (zoneId) {
    const scope = req.zoneScope;
    const mine = (scope?.zoneIds || []).map(String);
    if (!scope?.isSuperAdmin && mine.length && !mine.includes(String(zoneId))) {
      return 'You do not manage the zone you picked.';
    }
    if (!(await Zone.exists({ _id: zoneId }))) return 'That zone no longer exists.';
  }
  if (serviceIds?.length) {
    const found = await Category.countDocuments({ _id: { $in: serviceIds } });
    if (found !== serviceIds.length) return 'One of the services you picked no longer exists.';
  }
  if (subIds?.length) {
    const subs = await SubCategory.find({ _id: { $in: subIds } }).select('categoryId').lean();
    if (subs.length !== subIds.length) return 'One of the services you picked no longer exists.';
    // picking "Electrician > Fan" means Electrician is wanted too, so keep the parent on the record
    if (crm && serviceIds) {
      const have = new Set(serviceIds.map(String));
      subs.forEach((sub) => {
        if (sub.categoryId && !have.has(String(sub.categoryId))) {
          have.add(String(sub.categoryId));
          serviceIds.push(sub.categoryId);
        }
      });
      crm['crm.serviceRequirements'] = serviceIds;
    }
  }
  return null;
};

/** POST /api/admin/crm/people */
const createPerson = async (req, res) => {
  try {
    const name = clean(req.body.name, 80);
    const phone = normalizePhone(req.body.phone);
    if (!name) return res.status(400).json({ success: false, message: 'Name is required.' });
    if (!phone) return res.status(400).json({ success: false, message: 'Enter a valid 10-digit mobile number.' });

    const existing = await User.findOne({ phone: { $in: phoneVariants(phone) } }).select('_id name isDeleted').lean();
    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PHONE',
        existingId: existing.isDeleted ? undefined : String(existing._id),
        message: existing.isDeleted
          ? 'This number belongs to a deleted account.'
          : `${existing.name || 'Someone'} is already on the list with this number.`
      });
    }

    const crm = await readCrmFields(req.body, req.user?._id || req.user?.id);
    const problem = await validateZoneAndServices(req, crm['crm.zoneId'], crm['crm.serviceRequirements'], crm['crm.subServiceRequirements'], crm);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const email = String(req.body.email || '').trim().toLowerCase();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    }

    const user = await User.create({
      name,
      phone,
      email: email || undefined,
      role: 'user',
      isActive: true,
      isPhoneVerified: true,
      referralCode: await generateUniqueReferralCode(),
      crm: {
        altPhone: crm['crm.altPhone'] || '',
        note: crm['crm.note'] || '',
        followUpDate: crm['crm.followUpDate'] || null,
        zoneId: crm['crm.zoneId'] || null,
        priority: crm['crm.priority'] || null,
        leadSource: crm['crm.leadSource'] || null,
        tags: crm['crm.tags'] || [],
        serviceRequirements: crm['crm.serviceRequirements'] || [],
        subServiceRequirements: crm['crm.subServiceRequirements'] || [],
        source: 'admin',
        addedBy: req.user?._id || req.user?.id || null
      }
    });

    await crmHistory.record({
      userId: user._id,
      admin: req.user,
      kind: 'created',
      changes: await crmHistory.diff({}, user.toObject())
    });

    res.status(201).json({ success: true, message: `${name} added.`, data: { _id: user._id } });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'Someone with these details is already on the list.' });
    }
    console.error('[CRM] createPerson error:', error);
    res.status(500).json({ success: false, message: 'Could not add this person. Please try again.' });
  }
};

/** PUT /api/admin/crm/people/:id — the support details only; the profile is edited on the user page */
const updatePerson = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id).select('name phone crm').lean();
    if (!user) return res.status(404).json({ success: false, message: 'Person not found' });

    const crm = await readCrmFields(req.body, null);
    const problem = await validateZoneAndServices(req, crm['crm.zoneId'], crm['crm.serviceRequirements'], crm['crm.subServiceRequirements'], crm);
    if (problem) return res.status(400).json({ success: false, message: problem });

    if (req.body.name !== undefined) {
      const name = clean(req.body.name, 80);
      if (!name) return res.status(400).json({ success: false, message: 'Name cannot be empty.' });
      crm.name = name;
    }
    if (crm['crm.lastContactedAt'] === undefined && req.body.lastContactedAt) {
      return res.status(400).json({ success: false, message: 'The call date is not valid, or is in the future.' });
    }
    if (req.body.lastContactedAt !== undefined) {
      crm['crm.lastContactedBy'] = crm['crm.lastContactedAt'] ? (req.user?._id || req.user?.id || null) : null;
    }
    await User.updateOne({ _id: id }, { $set: crm });

    // A scheduled CRM follow-up must also appear in Today's Calls on its selected calendar day.
    // Keep completed/imported history intact; only replace pending manual follow-up rows.
    if (req.body.followUpDate !== undefined) {
      const followUpDate = crm['crm.followUpDate'];
      const dayKey = callDayKey(followUpDate);
      await CallPlan.deleteMany({ subjectType: 'user', subjectId: user._id, source: 'manual', status: 'pending', ...(dayKey ? { dayKey: { $ne: dayKey } } : {}) });
      if (dayKey) {
        await CallPlan.updateOne(
          { subjectType: 'user', subjectId: user._id, dayKey },
          { $set: { callDate: new Date(`${dayKey}T00:00:00+05:30`), source: 'manual', status: 'pending', doneAt: null, doneBy: null }, $setOnInsert: { createdBy: req.user?._id || req.user?.id || null, zoneId: crm['crm.zoneId'] || null } },
          { upsert: true }
        );
      }
    }

    // the $set keys are flat paths ("crm.note"), so shape them back into a record to compare
    const after = {};
    Object.entries(crm).forEach(([path, value]) => {
      const parts = path.split('.');
      let node = after;
      parts.slice(0, -1).forEach((k) => { node[k] = node[k] || {}; node = node[k]; });
      node[parts[parts.length - 1]] = value;
    });
    const changes = await crmHistory.diff(user, after);
    const calledNow = changes.find((c) => c.field === 'crm.lastContactedAt' && c.to);
    await crmHistory.record({
      userId: id,
      admin: req.user,
      kind: calledNow ? 'call' : 'updated',
      calledAt: calledNow ? crm['crm.lastContactedAt'] : null,
      changes
    });
    if (calledNow) await closeOpenCalls('user', user._id, req.user, crm['crm.lastContactedAt']);
    try { require('../../services/sheetSyncService').enqueue(id); } catch (e) { /* the Google Sheet is optional */ }

    res.json({ success: true, message: 'Saved.' });
  } catch (error) {
    console.error('[CRM] updatePerson error:', error);
    res.status(500).json({ success: false, message: 'Could not save. Please try again.' });
  }
};

/** POST /api/admin/crm/people/:id/contacted — support pressed Call */
const markContacted = async (req, res) => {
  try {
    const when = new Date();
    const set = { 'crm.lastContactedAt': when, 'crm.lastContactedBy': req.user?._id || req.user?.id || null };
    const note = clean(req.body?.note, 2000);
    if (note) set['crm.note'] = note;
    if (req.body?.followUpDate !== undefined) set['crm.followUpDate'] = parseDate(req.body.followUpDate);
    const before = await User.findById(req.params.id).select('crm.note crm.followUpDate').lean();
    if (!before) return res.status(404).json({ success: false, message: 'Person not found' });
    await User.updateOne({ _id: req.params.id }, { $set: set });

    const after = { crm: {} };
    Object.entries(set).forEach(([path, value]) => { after.crm[path.replace('crm.', '')] = value; });
    delete after.crm.lastContactedBy;
    await crmHistory.record({
      userId: req.params.id,
      admin: req.user,
      kind: 'call',
      calledAt: when,
      changes: await crmHistory.diff(before, after)
    });
    await closeOpenCalls('user', req.params.id, req.user, when);

    res.json({ success: true, data: { lastContactedAt: when } });
  } catch (error) {
    console.error('[CRM] markContacted error:', error);
    res.status(500).json({ success: false, message: 'Could not save the call' });
  }
};

/** GET /api/admin/crm/zone-services?zoneId= — what this zone sells (empty zone list = everywhere) */
const zoneServices = async (req, res) => {
  try {
    const zoneId = OID(req.query.zoneId);
    const query = { status: 'active' };
    if (zoneId) query.$or = [{ zoneIds: zoneId }, { zoneIds: { $size: 0 } }, { zoneIds: { $exists: false } }];
    const services = await Category.find(query).select('title zoneIds').sort({ title: 1 }).lean();
    // the services inside each category (Electrician > Fan, Light, Wiring), so the form can open them up
    const subs = await SubCategory.find({ categoryId: { $in: services.map((s) => s._id) }, status: 'active' })
      .select('title categoryId').sort({ sortOrder: 1, title: 1 }).lean();
    const byCategory = new Map();
    subs.forEach((s) => {
      const key = String(s.categoryId);
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key).push({ _id: s._id, title: s.title });
    });
    res.json({
      success: true,
      data: services.map((s) => ({ _id: s._id, title: s.title, subServices: byCategory.get(String(s._id)) || [] }))
    });
  } catch (error) {
    console.error('[CRM] zoneServices error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the service list' });
  }
};

/** GET /api/admin/crm/people/:id/history — every call and change on this person, newest first */
const personHistory = async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const rows = await CrmActivity.find({ userId: req.params.id })
      .sort({ createdAt: -1 }).limit(limit).lean();
    res.json({
      success: true,
      data: rows.map((r) => ({
        _id: r._id,
        at: r.createdAt,
        kind: r.kind,
        calledAt: r.calledAt,
        by: r.adminName || 'Admin',
        changes: r.changes || []
      }))
    });
  } catch (error) {
    console.error('[CRM] personHistory error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the history' });
  }
};

/** GET /api/admin/crm/search-details?phone= — platform profile, bookings and CRM/call history. */
const searchDetails = async (req, res) => {
  try {
    const phone = normalizePhone(req.query.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Enter a valid 10-digit mobile number.' });
    const bookingsOffset = Math.max(0, parseInt(req.query.bookingsOffset, 10) || 0);
    const logsOffset = Math.max(0, parseInt(req.query.logsOffset, 10) || 0);
    const pageSize = 100;
    const variants = phoneVariants(phone);
    const phonePattern = new RegExp(phone.split('').join('\\D*'));
    const userScope = await getCityOnlyFilter(req.user);
    const vendorScope = await getVendorQueryFilter(req.user);
    const [user, vendor] = await Promise.all([
      User.findOne({ $and: [{ isDeleted: { $ne: true }, role: { $ne: 'admin' } }, { $or: [{ phone: { $in: variants } }, { 'crm.altPhone': { $in: variants } }, { phone: phonePattern }, { 'crm.altPhone': phonePattern }] }, userScope] })
        .select('name phone email isActive createdAt addresses crm loyaltyPoints wallet referralCode').populate('crm.tags', 'name color').populate('crm.priority', 'name color').populate('crm.leadSource', 'name').populate('crm.zoneId', 'name').populate('crm.ivrAgentId', 'name number').populate('crm.serviceRequirements', 'title').populate('crm.subServiceRequirements', 'title').lean(),
      Vendor.findOne({ $and: [{ isDeleted: { $ne: true } }, { $or: [{ phone: { $in: variants } }, { alternatePhone: { $in: variants } }, { phone: phonePattern }, { alternatePhone: phonePattern }] }, vendorScope] })
        .select('name businessName phone alternatePhone email isActive approvalStatus createdAt address zoneId zoneIds categories crm').populate('crm.tags', 'name color').populate('crm.priority', 'name color').populate('zoneIds', 'name').populate('categories', 'title').lean()
    ]);
    const records = [];
    if (user) records.push({ type: 'user', id: user._id, doc: user });
    if (vendor) records.push({ type: 'vendor', id: vendor._id, doc: vendor });
    if (!records.length) return res.json({ success: true, data: [] });

    const data = await Promise.all(records.map(async ({ type, id, doc }) => {
      const bookingFilter = type === 'user' ? { userId: id } : { vendorId: id };
      const activityFilter = type === 'user' ? { userId: id } : { vendorId: id };
      // every support ticket about this person that THIS admin may see (internal ones only if assigned to them)
      const Ticket = require('../../models/Ticket');
      const ticketScope = await require('./adminSupportController').ticketScopeFilter(req.user);
      const ticketFilter = { creatorId: id, creatorRole: type === 'user' ? 'user' : 'vendor', ...(Object.keys(ticketScope).length ? { $and: [ticketScope] } : {}) };
      const [ticketRows, ticketStatusCounts] = await Promise.all([
        Ticket.find(ticketFilter).sort({ createdAt: -1 }).limit(100)
          .select('ticketNumber subject category priority status visibility origin createdByAdmin assignedTo createdAt updatedAt rating relatedBookingId messages')
          .populate('assignedTo', 'name').populate('createdByAdmin', 'name').populate('relatedBookingId', 'bookingNumber').lean(),
        Ticket.aggregate([{ $match: ticketFilter }, { $group: { _id: '$status', n: { $sum: 1 } } }])
      ]);
      const tickets = {
        total: ticketStatusCounts.reduce((s, x) => s + x.n, 0),
        byStatus: Object.fromEntries(ticketStatusCounts.map((x) => [x._id, x.n])),
        items: ticketRows.map((t) => {
          const msgs = t.messages || [];
          const last = msgs[msgs.length - 1];
          return {
            _id: t._id, ticketNumber: t.ticketNumber, subject: t.subject, category: t.category, priority: t.priority, status: t.status,
            visibility: t.visibility || 'public', origin: t.origin, createdAt: t.createdAt, updatedAt: t.updatedAt,
            raisedBy: t.createdByAdmin ? (t.createdByAdmin.name || 'Admin') : (type === 'user' ? 'Customer' : 'Vendor'),
            byAdmin: Boolean(t.createdByAdmin), assignedTo: t.assignedTo?.name || '', booking: t.relatedBookingId?.bookingNumber || '',
            rating: t.rating?.score || null, messageCount: msgs.length,
            lastMessage: last ? { by: last.sender, text: String(last.message || '').slice(0, 160), at: last.createdAt } : null
          };
        })
      };

      const [bookingCount, statusCounts, bookings, logs, callCount, logCount] = await Promise.all([
        Booking.countDocuments(bookingFilter),
        Booking.aggregate([{ $match: bookingFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
        Booking.find(bookingFilter).select('bookingNumber shortReference status paymentStatus serviceName serviceCategory totalAmount finalAmount scheduledDate createdAt vendorId userId').sort({ createdAt: -1 }).skip(bookingsOffset).limit(pageSize).lean(),
        CrmActivity.find(activityFilter).sort({ createdAt: -1 }).skip(logsOffset).limit(pageSize).lean(),
        CrmActivity.countDocuments({ ...activityFilter, kind: 'call' }),
        CrmActivity.countDocuments(activityFilter)
      ]);
      return {
        type,
        profile: doc,
        bookingCount,
        bookingsOffset,
        bookingStatusCounts: Object.fromEntries(statusCounts.map((x) => [x._id || 'unknown', x.count])),
        bookings,
        bookingsTotal: bookingCount,
        callCount,
        tickets,
        logsOffset,
        logsTotal: logCount,
        logs: logs.map((x) => ({ _id: x._id, at: x.createdAt, kind: x.kind, calledAt: x.calledAt, by: x.adminName || 'Admin', changes: x.changes || [] }))
      };
    }));
    res.json({ success: true, data });
  } catch (error) {
    console.error('[CRM] searchDetails error:', error);
    res.status(500).json({ success: false, message: 'Could not load the platform details.' });
  }
};

/**
 * The CRM Logs page: every call and change, for every person, in one place.
 *
 * Who an admin may read is decided by the zone the person is in **right now**, not the zone they were
 * in when the line was written. Move someone from Indore to Bhopal and their whole history moves with
 * them: the Indore admin stops seeing it, the Bhopal admin starts. A person with no zone set belongs
 * to nobody, so only the Super Admin sees them.
 */
const crmLogs = async (req, res) => {
  try {
    const q = req.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 25));

    const match = {};
    if (['created', 'updated', 'call', 'imported'].includes(q.kind)) match.kind = q.kind;
    if (OID(q.adminId)) match.adminId = OID(q.adminId);
    if (q.type === 'user') match.userId = { $ne: null };
    if (q.type === 'vendor') match.vendorId = { $ne: null };
    const from = parseDate(q.from);
    const to = parseDate(q.to);
    if (from || to) {
      match.createdAt = {};
      if (from) match.createdAt.$gte = from;
      if (to) { const end = new Date(to); end.setHours(23, 59, 59, 999); match.createdAt.$lte = end; }
    }

    // who this admin is allowed to read, by the person's zone today
    const scope = await getAdminZoneScope(req.user);
    const personMatch = {};
    if (!scope.isSuperAdmin) {
      const mine = (scope.zoneIds || []).map((z) => new mongoose.Types.ObjectId(String(z)));
      if (!mine.length) return res.json({ success: true, data: [], pagination: { page, limit, total: 0, pages: 1 } });
      personMatch.zoneIds = { $in: mine };
    }
    if (OID(q.zoneId)) personMatch.zoneIds = OID(q.zoneId);
    const search = clean(q.search, 80);
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      const digits = search.replace(/\D/g, '');
      const phoneRe = digits.length >= 3 ? new RegExp(escapeRegex(digits.length > 10 ? digits.slice(-10) : digits)) : re;
      personMatch.$or = [{ 'person.name': re }, { 'person.businessName': re }, { 'person.phone': phoneRe }, { adminName: re }, { 'changes.to': re }, { 'changes.from': re }];
    }

    const rows = await CrmActivity.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u' } },
      { $lookup: { from: 'vendors', localField: 'vendorId', foreignField: '_id', as: 'v' } },
      {
        $addFields: {
          type: { $cond: [{ $ifNull: ['$vendorId', false] }, 'vendor', 'user'] },
          person: { $ifNull: [{ $arrayElemAt: ['$v', 0] }, { $arrayElemAt: ['$u', 0] }] }
        }
      },
      { $match: { person: { $ne: null } } },
      {
        $addFields: {
          // a vendor serves the zones on their record; a user belongs to the zone an admin gave them
          zoneIds: {
            $cond: [
              { $eq: ['$type', 'vendor'] },
              { $setDifference: [{ $setUnion: [{ $ifNull: ['$person.zoneIds', []] }, ['$person.zoneId']] }, [null]] },
              { $setDifference: [['$person.crm.zoneId'], [null]] }
            ]
          }
        }
      },
      ...(Object.keys(personMatch).length ? [{ $match: personMatch }] : []),
      {
        $facet: {
          rows: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            { $lookup: { from: 'zones', localField: 'zoneIds', foreignField: '_id', as: 'zone' } },
            {
              $project: {
                createdAt: 1, kind: 1, type: 1, calledAt: 1, adminName: 1, changes: 1,
                person: { _id: 1, name: 1, businessName: 1, phone: 1 },
                zone: { $map: { input: '$zone', as: 'z', in: '$$z.name' } }
              }
            }
          ],
          total: [{ $count: 'n' }]
        }
      }
    ]).allowDiskUse(true);

    const total = rows[0]?.total?.[0]?.n || 0;
    res.json({
      success: true,
      data: (rows[0]?.rows || []).map((r) => ({
        _id: r._id,
        at: r.createdAt,
        kind: r.kind,
        type: r.type,
        calledAt: r.calledAt,
        by: r.adminName || 'Admin',
        zone: (r.zone || []).join(', '),
        person: { _id: r.person._id, name: r.person.businessName || r.person.name, phone: r.person.phone },
        changes: r.changes || []
      })),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
    });
  } catch (error) {
    console.error('[CRM] crmLogs error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the CRM logs' });
  }
};

/** GET /api/admin/crm/logs/admins — the people who appear in the logs, for the filter */
const crmLogAdmins = async (req, res) => {
  try {
    const rows = await CrmActivity.aggregate([
      { $group: { _id: '$adminId', name: { $last: '$adminName' } } },
      { $sort: { name: 1 } },
      { $limit: 200 }
    ]);
    res.json({ success: true, data: rows.filter((r) => r._id).map((r) => ({ _id: r._id, name: r.name || 'Admin' })) });
  } catch (error) {
    console.error('[CRM] crmLogAdmins error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the admin list' });
  }
};

module.exports = {
  LATEST_STAGE,
  listPeople,
  personHistory,
  searchDetails,
  crmLogs,
  crmLogAdmins,
  peopleStats,
  createPerson,
  updatePerson,
  markContacted,
  zoneServices,
  // shared with the import/export controller
  _internals: { normalizePhone, phoneVariants, parseDate, clean, OID, oidList, buildMatch, STATS_STAGES, LABEL_STAGES, shapeRow, generateUniqueReferralCode }
};
