const mongoose = require('mongoose');
const CrmActivity = require('../models/CrmActivity');

/**
 * Works out, in plain words, what changed on a person in the support list, and writes it to their
 * history. Nothing here is allowed to break the save it belongs to: if the history cannot be written
 * the change still stands, and the failure only reaches the log.
 */

// field -> what support calls it on screen
const FIELDS = [
  ['name', 'Name', 'text'],
  ['crm.altPhone', 'Alternate number', 'text'],
  ['crm.note', 'Note', 'text'],
  ['crm.callOutcome', 'Call outcome', 'text'],
  ['crm.nextAction', 'Next action', 'text'],
  ['crm.otherService', 'Other service', 'text'],
  ['crm.followUpDate', 'Next call on', 'followup'],
  ['crm.lastContactedAt', 'Call done', 'datetime'],
  ['crm.zoneId', 'Zone', 'Zone'],
  ['crm.priority', 'Priority', 'CrmTag'],
  ['crm.leadSource', 'Source', 'CrmTag'],
  ['crm.tags', 'Tags', 'CrmTag'],
  ['crm.serviceRequirements', 'Service requirement', 'Category'],
  ['crm.subServiceRequirements', 'Services inside', 'SubCategory']
];

// A vendor's zone and services belong to the vendor record and are changed in Vendor Settings, so
// support only ever changes these.
const VENDOR_FIELDS = [
  ['crm.note', 'Note', 'text'],
  ['crm.followUpDate', 'Next call on', 'followup'],
  ['crm.lastContactedAt', 'Call done', 'datetime'],
  ['crm.priority', 'Priority', 'CrmTag'],
  ['crm.tags', 'Tags', 'CrmTag']
];

const TITLE_FIELD = { Zone: 'name', CrmTag: 'name', Category: 'title', SubCategory: 'title' };

const at = (doc, path) => path.split('.').reduce((o, k) => (o === null || o === undefined ? o : o[k]), doc);
const asArray = (v) => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
const idText = (v) => String(v?._id || v || '');

const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/** Reads the names of every id either side of the change refers to, in one go per collection. */
const loadNames = async (before, after, fields = FIELDS) => {
  const wanted = new Map(); // model -> Set of id
  fields.forEach(([path, , kind]) => {
    if (!TITLE_FIELD[kind]) return;
    [...asArray(at(before, path)), ...asArray(at(after, path))].forEach((v) => {
      const id = idText(v);
      if (!mongoose.isValidObjectId(id)) return;
      if (!wanted.has(kind)) wanted.set(kind, new Set());
      wanted.get(kind).add(id);
    });
  });

  const names = new Map();
  await Promise.all([...wanted.entries()].map(async ([model, ids]) => {
    try {
      const field = TITLE_FIELD[model];
      const docs = await mongoose.model(model).find({ _id: { $in: [...ids] } }).select(field).lean();
      docs.forEach((d) => names.set(String(d._id), d[field] || ''));
    } catch { /* a model that is not registered just leaves the ids unnamed */ }
  }));
  return names;
};

const render = (value, kind, names) => {
  if (kind === 'date') return fmtDate(value);
  // a next call without a time is stored at midnight UTC: show the day only; otherwise the day and time
  if (kind === 'followup') { const d = new Date(value); return value && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 ? fmtDate(value) : fmtDateTime(value); }
  if (kind === 'datetime') return fmtDateTime(value);
  if (kind === 'text') return String(value ?? '').trim();
  return asArray(value)
    .map((v) => names.get(idText(v)) || '')
    .filter(Boolean)
    .sort()
    .join(', ');
};

/** The list of changes between two versions of a person, already written out in words. */
const diff = async (before, after, fields = FIELDS) => {
  const names = await loadNames(before, after, fields);
  const changes = [];
  fields.forEach(([path, label, kind]) => {
    if (at(after, path) === undefined) return; // this save did not touch the field
    const from = render(at(before, path), kind, names);
    const to = render(at(after, path), kind, names);
    if (from !== to) changes.push({ field: path, label, from, to });
  });
  return changes;
};

/** Writes one line of history. Never throws. */
const record = async ({ userId = null, vendorId = null, admin, kind, changes = [], calledAt = null }) => {
  try {
    if (!userId && !vendorId) return null;
    if (kind === 'updated' && changes.length === 0) return null; // nothing actually changed
    return await CrmActivity.create({
      userId,
      vendorId,
      adminId: admin?._id || admin?.id || null,
      adminName: admin?.name || '',
      kind,
      calledAt,
      changes
    });
  } catch (err) {
    console.error('[CRM history] could not be written:', err.message);
    return null;
  }
};

/** Same, for the Excel import, where there can be thousands in one go. */
const recordMany = async (rows) => {
  try {
    const docs = rows.filter((r) => (r.userId || r.vendorId) && (r.kind !== 'updated' || (r.changes || []).length));
    if (docs.length) await CrmActivity.insertMany(docs, { ordered: false });
  } catch (err) {
    console.error('[CRM history] import history could not be written:', err.message);
  }
};

module.exports = { diff, record, recordMany, FIELDS, VENDOR_FIELDS };
