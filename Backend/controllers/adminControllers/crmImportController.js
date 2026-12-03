const ExcelJS = require('exceljs');
const User = require('../../models/User');
const Zone = require('../../models/Zone');
const Category = require('../../models/Category');
const SubCategory = require('../../models/SubCategory');
const CrmTag = require('../../models/CrmTag');
const people = require('./crmPeopleController');
const crmHistory = require('../../utils/crmHistory');

const { normalizePhone, phoneVariants, parseDate, clean, buildMatch, STATS_STAGES, LABEL_STAGES, shapeRow, generateUniqueReferralCode } = people._internals;

/**
 * Excel / CSV upload and download for the support lists (Admin > Users > Bulk upload).
 *
 * The upload runs twice over the same file: once as a preview, which only reads and reports what would
 * happen, and once to commit. Nothing is written until the admin has seen the preview and pressed the
 * button, so a wrong file costs nothing. Rows for people already on the list update their support
 * details instead of making a second record.
 */

const MAX_ROWS = 5000;

// A sheet column can be headed in many ways; all of these land on the same field.
const COLUMNS = [
  { key: 'name', label: 'Name', required: true, aliases: ['name', 'full name', 'customer name', 'user name', 'person'] },
  { key: 'phone', label: 'Phone', required: true, aliases: ['phone', 'phone number', 'mobile', 'mobile number', 'contact', 'contact number', 'number'] },
  { key: 'altPhone', label: 'Alternate Number', aliases: ['alternate number', 'alt phone', 'alternate phone', 'second number', 'other number', 'alternate'] },
  { key: 'email', label: 'Email', aliases: ['email', 'email id', 'e-mail'] },
  { key: 'zone', label: 'Zone', aliases: ['zone', 'city', 'area'] },
  { key: 'services', label: 'Service Requirement', aliases: ['service requirement', 'service', 'services', 'requirement', 'service required'] },
  { key: 'tags', label: 'Tags', aliases: ['tags', 'tag', 'labels'] },
  { key: 'priority', label: 'Priority', aliases: ['priority', 'priority tag'] },
  { key: 'followUpDate', label: 'Follow-up Date', aliases: ['follow-up date', 'follow up date', 'followup', 'follow up', 'callback date', 'date'] },
  { key: 'note', label: 'Note', aliases: ['note', 'notes', 'remark', 'remarks', 'comment'] }
];

const headerKey = (text) => {
  const t = String(text ?? '').toLowerCase().replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
  return COLUMNS.find((c) => c.aliases.includes(t))?.key || null;
};

const splitList = (v) => String(v ?? '').split(/[,;|/]/).map((s) => s.trim()).filter(Boolean);
const lower = (v) => String(v ?? '').trim().toLowerCase();

// ── reading the uploaded file ────────────────────────────────────────────────

/** A quoted-field-safe CSV reader (a note with a comma inside quotes stays one cell). */
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^﻿/, '');
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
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

const cellText = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (value.text) return String(value.text);
    if (value.result !== undefined) return String(value.result);
    if (Array.isArray(value.richText)) return value.richText.map((p) => p.text).join('');
    if (value.hyperlink) return String(value.hyperlink);
    return '';
  }
  return String(value);
};

/** The file as a list of plain {key: text} rows, plus which columns were recognised. */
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

  const headerRow = grid[0].map(headerKey);
  const recognised = headerRow.filter(Boolean);
  if (!recognised.includes('name') || !recognised.includes('phone')) {
    throw new Error('The sheet needs a "Name" column and a "Phone" column. Download the sample file and use its headings.');
  }

  const rows = grid.slice(1, MAX_ROWS + 1).map((cells, i) => {
    const row = { _line: i + 2 };
    headerRow.forEach((key, col) => { if (key) row[key] = String(cells[col] ?? '').trim(); });
    return row;
  });
  return { rows, recognised, ignored: grid[0].filter((_, i) => !headerRow[i]).map((h) => String(h).trim()).filter(Boolean), truncated: grid.length - 1 > MAX_ROWS };
};

// ── turning text into real records ───────────────────────────────────────────

/** Everything the rows refer to by name, looked up once. */
const loadLookups = async (req) => {
  const [zones, services, subServices, tags] = await Promise.all([
    Zone.find().select('name').lean(),
    Category.find({ status: 'active' }).select('title').lean(),
    SubCategory.find({ status: 'active' }).select('title categoryId').lean(),
    CrmTag.find({ isActive: true }).select('name kind').lean()
  ]);
  const scope = req.zoneScope || {};
  const allowedZones = scope.isSuperAdmin || !(scope.zoneIds || []).length
    ? null
    : new Set((scope.zoneIds || []).map(String));
  return {
    zones: new Map(zones.map((z) => [lower(z.name), z])),
    services: new Map(services.map((s) => [lower(s.title), s])),
    subServices: new Map(subServices.map((s) => [lower(s.title), s])),
    tags: new Map(tags.filter((t) => t.kind === 'tag').map((t) => [lower(t.name), t])),
    priorities: new Map(tags.filter((t) => t.kind === 'priority').map((t) => [lower(t.name), t])),
    allowedZones
  };
};

/**
 * Checks one sheet row and says what would happen to it.
 * `create` is only ever filled in during the commit run, where missing tags may be made on the fly.
 */
const planRow = (row, look, seenPhones, existingByPhone) => {
  const problems = [];
  const name = clean(row.name, 80);
  const phone = normalizePhone(row.phone);
  if (!name) problems.push('no name');
  if (!row.phone) problems.push('no phone number');
  else if (!phone) problems.push(`"${String(row.phone).trim()}" is not a 10-digit mobile number`);

  const plan = { line: row._line, name, phone, raw: row, problems, newTagNames: [], newPriorityName: '' };

  if (phone) {
    if (seenPhones.has(phone)) problems.push(`the same number is on line ${seenPhones.get(phone)}`);
    else seenPhones.set(phone, row._line);
  }

  const email = lower(row.email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) problems.push(`"${row.email}" is not a valid email`);
  else plan.email = email;

  if (row.zone) {
    const zone = look.zones.get(lower(row.zone));
    if (!zone) problems.push(`zone "${row.zone}" does not exist`);
    else if (look.allowedZones && !look.allowedZones.has(String(zone._id))) problems.push(`you do not manage the zone "${row.zone}"`);
    else plan.zoneId = zone._id;
  }

  plan.serviceIds = [];
  plan.subServiceIds = [];
  splitList(row.services).forEach((title) => {
    const category = look.services.get(lower(title));
    if (category) { plan.serviceIds.push(category._id); return; }
    // a service inside a category, e.g. "Fan": take it, and its category with it
    const sub = look.subServices.get(lower(title));
    if (sub) {
      plan.subServiceIds.push(sub._id);
      if (sub.categoryId && !plan.serviceIds.some((id) => String(id) === String(sub.categoryId))) plan.serviceIds.push(sub.categoryId);
      return;
    }
    problems.push(`service "${title}" does not exist`);
  });

  plan.tagIds = [];
  splitList(row.tags).forEach((t) => {
    const found = look.tags.get(lower(t));
    if (found) plan.tagIds.push(found._id);
    else plan.newTagNames.push(clean(t));
  });

  if (row.priority) {
    const found = look.priorities.get(lower(row.priority));
    if (found) plan.priorityId = found._id;
    else plan.newPriorityName = clean(row.priority);
  }

  if (row.followUpDate) {
    const d = parseDate(row.followUpDate);
    if (!d) problems.push(`"${row.followUpDate}" is not a date (use DD/MM/YYYY)`);
    else plan.followUpDate = d;
  }

  plan.altPhone = normalizePhone(row.altPhone) || clean(row.altPhone, 20);
  plan.note = clean(row.note, 2000);

  const existing = phone ? existingByPhone.get(phone) : null;
  plan.existing = existing || null;
  plan.action = problems.length ? 'skip' : (existing ? 'update' : 'create');
  return plan;
};

// ── the endpoint ─────────────────────────────────────────────────────────────

/** POST /api/admin/crm/people/import?mode=preview|commit (multipart: file) */
const importPeople = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose an Excel (.xlsx) or CSV file first.' });
    const commit = String(req.query.mode) === 'commit';
    const createMissingTags = String(req.body?.createMissingTags ?? 'true') !== 'false';

    let sheet;
    try {
      sheet = await readSheet(req.file);
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!sheet.rows.length) return res.status(400).json({ success: false, message: 'The file has headings but no rows.' });

    const look = await loadLookups(req);
    const phones = sheet.rows.map((r) => normalizePhone(r.phone)).filter(Boolean);
    const existingDocs = phones.length
      ? await User.find({ phone: { $in: phones.flatMap(phoneVariants) } }).select('_id name phone isDeleted').lean()
      : [];
    const existingByPhone = new Map(existingDocs.map((d) => [normalizePhone(d.phone), d]));

    const seenPhones = new Map();
    const plans = sheet.rows.map((r) => planRow(r, look, seenPhones, existingByPhone));

    const summary = {
      rows: plans.length,
      create: plans.filter((p) => p.action === 'create').length,
      update: plans.filter((p) => p.action === 'update').length,
      skip: plans.filter((p) => p.action === 'skip').length,
      newTags: [...new Set(plans.flatMap((p) => p.newTagNames))],
      newPriorities: [...new Set(plans.map((p) => p.newPriorityName).filter(Boolean))],
      ignoredColumns: sheet.ignored,
      truncated: sheet.truncated
    };

    const preview = plans.slice(0, 50).map((p) => ({
      line: p.line, name: p.name, phone: p.phone, action: p.action, problems: p.problems,
      zone: p.raw.zone || '', services: p.raw.services || '', tags: p.raw.tags || '', priority: p.raw.priority || '',
      existingName: p.existing?.name || ''
    }));
    const problemRows = plans.filter((p) => p.problems.length).slice(0, 200)
      .map((p) => ({ line: p.line, name: p.name || p.raw.name || '', phone: p.raw.phone || '', problems: p.problems }));

    if (!commit) {
      return res.json({ success: true, mode: 'preview', data: { summary, preview, problemRows } });
    }

    // ── commit ──
    if (createMissingTags) {
      const adminId = req.user?._id || req.user?.id || null;
      const mk = async (name, kind) => {
        const doc = await CrmTag.findOneAndUpdate(
          { kind, name },
          { $setOnInsert: { name, kind, color: kind === 'priority' ? '#dc2626' : '#2563eb', createdBy: adminId }, $set: { isActive: true } },
          { upsert: true, new: true, collation: { locale: 'en', strength: 2 } }
        );
        return doc;
      };
      for (const name of summary.newTags) look.tags.set(lower(name), await mk(name, 'tag'));
      for (const name of summary.newPriorities) look.priorities.set(lower(name), await mk(name, 'priority'));
      plans.forEach((p) => {
        p.newTagNames.forEach((n) => { const t = look.tags.get(lower(n)); if (t) p.tagIds.push(t._id); });
        if (p.newPriorityName) p.priorityId = look.priorities.get(lower(p.newPriorityName))?._id || p.priorityId;
      });
    }

    const adminId = req.user?._id || req.user?.id || null;
    const crmOf = (p, source) => {
      const crm = { source, addedBy: adminId };
      if (p.altPhone) crm.altPhone = p.altPhone;
      if (p.note) crm.note = p.note;
      if (p.followUpDate) crm.followUpDate = p.followUpDate;
      if (p.zoneId) { crm.zoneId = p.zoneId; crm.zoneSource = 'manual'; }
      if (p.priorityId) crm.priority = p.priorityId;
      if (p.tagIds.length) crm.tags = p.tagIds;
      if (p.serviceIds.length) crm.serviceRequirements = p.serviceIds;
      if (p.subServiceIds.length) crm.subServiceRequirements = p.subServiceIds;
      return crm;
    };

    let created = 0;
    let updated = 0;
    const failures = [];
    const history = [];
    const adminName = (await require('../../models/Admin').findById(adminId).select('name').lean())?.name || '';

    for (const p of plans) {
      if (p.action === 'skip') continue;
      try {
        if (p.action === 'update') {
          const set = {};
          Object.entries(crmOf(p, undefined)).forEach(([k, v]) => { if (k !== 'source' && v !== undefined) set[`crm.${k}`] = v; });
          if (p.name) set.name = p.name;
          if (p.email) set.email = p.email;
          const before = await User.findById(p.existing._id).select('name crm').lean();
          await User.updateOne({ _id: p.existing._id }, { $set: set });
          const after = {};
          Object.entries(set).forEach(([path, value]) => {
            const parts = path.split('.');
            let node = after;
            parts.slice(0, -1).forEach((k) => { node[k] = node[k] || {}; node = node[k]; });
            node[parts[parts.length - 1]] = value;
          });
          history.push({ userId: p.existing._id, adminId, adminName, kind: 'imported', changes: await crmHistory.diff(before, after) });
          updated += 1;
        } else {
          const made = await User.create({
            name: p.name,
            phone: p.phone,
            email: p.email || undefined,
            role: 'user',
            isActive: true,
            isPhoneVerified: true,
            referralCode: await generateUniqueReferralCode(),
            crm: crmOf(p, 'import')
          });
          history.push({ userId: made._id, adminId, adminName, kind: 'imported', changes: await crmHistory.diff({}, made.toObject()) });
          created += 1;
        }
      } catch (err) {
        failures.push({ line: p.line, name: p.name, phone: p.phone, problems: [err?.code === 11000 ? 'already on the list' : (err.message || 'could not be saved')] });
      }
    }

    await crmHistory.recordMany(history);

    res.json({
      success: true,
      mode: 'commit',
      message: `${created} added, ${updated} updated, ${summary.skip + failures.length} skipped.`,
      data: { summary: { ...summary, created, updated, failed: failures.length }, problemRows: [...problemRows, ...failures].slice(0, 200) }
    });
  } catch (error) {
    console.error('[CRM] importPeople error:', error);
    res.status(500).json({ success: false, message: 'Could not read the file. Please check it and try again.' });
  }
};

// ── downloads ────────────────────────────────────────────────────────────────

const sendWorkbook = async (res, workbook, filename) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await workbook.xlsx.write(res);
  res.end();
};

const styleHeader = (sheet, widths) => {
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
  sheet.getRow(1).height = 22;
  sheet.columns.forEach((c, i) => { c.width = widths[i] || 18; });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
};

/** GET /api/admin/crm/people/template — the sample file, with this account's real zone / service names */
const downloadTemplate = async (req, res) => {
  try {
    const look = await loadLookups(req);
    const zoneNames = [...look.zones.values()]
      .filter((z) => !look.allowedZones || look.allowedZones.has(String(z._id)))
      .map((z) => z.name);
    const serviceNames = [...look.services.values()].map((s) => s.title);
    const subNames = [...look.subServices.values()].map((s) => s.title);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Doormeets Admin';
    const sheet = wb.addWorksheet('Users');
    sheet.columns = COLUMNS.map((c) => ({ header: c.required ? `${c.label}*` : c.label, key: c.key }));
    styleHeader(sheet, [22, 15, 18, 26, 18, 30, 24, 14, 16, 36]);
    sheet.addRow({
      name: 'Ramesh Sharma',
      phone: '9876543210',
      altPhone: '9123456780',
      email: 'ramesh@example.com',
      zone: zoneNames[0] || 'Indore',
      services: serviceNames.slice(0, 2).join(', ') || 'Electrician',
      tags: 'Interested, Call back',
      priority: 'Hot',
      followUpDate: '25/12/2026',
      note: 'Wants a quote for 2 rooms'
    });
    sheet.getRow(2).font = { italic: true, color: { argb: 'FF9CA3AF' } };

    const help = wb.addWorksheet('How to fill');
    help.columns = [{ header: 'Column', key: 'c' }, { header: 'What to write', key: 'w' }];
    styleHeader(help, [26, 90]);
    [
      ['Name*', 'The person\'s name. Required.'],
      ['Phone*', '10-digit mobile number. +91 and spaces are fine. Required.'],
      ['Alternate Number', 'A second number to try. Optional.'],
      ['Email', 'Optional.'],
      ['Zone', `One of: ${zoneNames.join(', ') || '(no zones yet)'}`],
      ['Service Requirement', `What they asked for, comma separated. A whole category (${serviceNames.slice(0, 2).join(', ') || 'Electrician'}) or one service inside it (${subNames.slice(0, 3).join(', ') || 'Fan, Light'}). Naming a service adds its category too.`],
      ['Tags', 'Comma separated. A tag that does not exist yet is created for you.'],
      ['Priority', 'One word, e.g. Hot / Warm / Cold. Created for you if it does not exist.'],
      ['Follow-up Date', 'DD/MM/YYYY — the day support should call.'],
      ['Note', 'Anything support should know before calling.'],
      ['', ''],
      ['Already on the list?', 'A row whose number is already saved updates that person instead of adding them twice.'],
      ['Row limit', `${MAX_ROWS} rows per file.`]
    ].forEach(([c, w]) => help.addRow({ c, w }));
    help.getColumn('w').alignment = { wrapText: true, vertical: 'top' };

    await sendWorkbook(res, wb, 'doormeets-users-template.xlsx');
  } catch (error) {
    console.error('[CRM] downloadTemplate error:', error);
    res.status(500).json({ success: false, message: 'Could not build the sample file' });
  }
};

/** GET /api/admin/crm/people/export?segment=... — the list as it is filtered on screen */
const exportPeople = async (req, res) => {
  try {
    const segment = req.query.segment === 'customers' ? 'customers' : 'users';
    // mode=latest: only people who are new or whose details changed since they were last exported; mode=all (default): everyone
    const latest = req.query.mode === 'latest';
    const match = await buildMatch(req);
    const rows = await User.aggregate([
      { $match: match },
      ...(latest ? [people.LATEST_STAGE] : []),
      ...STATS_STAGES,
      { $match: segment === 'customers' ? { 'stats.completed': { $gt: 0 } } : { 'stats.completed': { $lte: 0 } } },
      { $sort: { createdAt: -1 } },
      { $limit: 20000 },
      ...LABEL_STAGES
    ]).allowDiskUse(true);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Doormeets Admin';
    const sheet = wb.addWorksheet(segment === 'customers' ? 'Customers' : 'Users');
    sheet.columns = [
      { header: 'Name', key: 'name' }, { header: 'Phone', key: 'phone' }, { header: 'Alternate Number', key: 'alt' },
      { header: 'Email', key: 'email' }, { header: 'Zone', key: 'zone' }, { header: 'Service Requirement', key: 'services' }, { header: 'Services inside', key: 'subServices' },
      { header: 'Tags', key: 'tags' }, { header: 'Priority', key: 'priority' }, { header: 'Follow-up Date', key: 'followUp' },
      { header: 'Note', key: 'note' }, { header: 'Added by', key: 'source' }, { header: 'Last called', key: 'contacted' },
      { header: 'Bookings', key: 'bookings' }, { header: 'Completed', key: 'completed' }, { header: 'Total spent', key: 'spent' },
      { header: 'Status', key: 'status' }, { header: 'Joined', key: 'joined' }
    ];
    styleHeader(sheet, [22, 14, 16, 24, 16, 28, 28, 22, 12, 14, 36, 12, 16, 10, 11, 13, 10, 14]);

    const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN') : '');
    const SOURCE = { app: 'Signed up', admin: 'Added by admin', import: 'Excel import' };
    rows.map(shapeRow).forEach((p) => sheet.addRow({
      name: p.name, phone: p.phone, alt: p.crm.altPhone, email: p.email || '',
      zone: p.crm.zone?.name || '', services: p.crm.serviceRequirements.map((s) => s.title).join(', '),
      subServices: (p.crm.subServiceRequirements || []).map((s) => s.title).join(', '),
      tags: p.crm.tags.map((t) => t.name).join(', '), priority: p.crm.priority?.name || '',
      followUp: date(p.crm.followUpDate), note: p.crm.note,
      source: SOURCE[p.crm.source] || p.crm.source, contacted: date(p.crm.lastContactedAt),
      bookings: p.stats.totalBookings, completed: p.stats.completedBookings, spent: p.stats.totalSpent,
      status: p.isActive ? 'Active' : 'Blocked', joined: date(p.createdAt)
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    // the people who went out in a "Latest info" file are now "shared": they only come again after they change
    if (latest && rows.length) await User.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { 'crm.exportedAt': new Date() } });
    res.setHeader('X-Export-Rows', String(rows.length));
    res.setHeader('Access-Control-Expose-Headers', 'X-Export-Rows, Content-Disposition');
    await sendWorkbook(res, wb, `doormeets-${segment}${latest ? '-latest' : ''}-${stamp}.xlsx`);
  } catch (error) {
    console.error('[CRM] exportPeople error:', error);
    res.status(500).json({ success: false, message: 'Could not build the file' });
  }
};

/** POST /api/admin/crm/people/mark-exported?segment=...&<same filters> — count the whole current list as already shared (no file) */
const markExported = async (req, res) => {
  try {
    const segment = req.query.segment === 'customers' ? 'customers' : 'users';
    const match = await buildMatch(req);
    const ids = await User.aggregate([
      { $match: match }, ...STATS_STAGES,
      { $match: segment === 'customers' ? { 'stats.completed': { $gt: 0 } } : { 'stats.completed': { $lte: 0 } } },
      { $project: { _id: 1 } }
    ]).allowDiskUse(true);
    if (ids.length) await User.updateMany({ _id: { $in: ids.map((r) => r._id) } }, { $set: { 'crm.exportedAt': new Date() } });
    res.json({ success: true, count: ids.length, message: `${ids.length} people marked as already shared` });
  } catch (error) {
    console.error('[CRM] markExported error:', error);
    res.status(500).json({ success: false, message: 'Could not mark the list' });
  }
};

/** POST /api/admin/crm/people/:id/sync — put this person in the next "Latest info" export */
const syncPerson = async (req, res) => {
  try {
    const r = await User.updateOne({ _id: req.params.id }, { $set: { 'crm.changedAt': new Date() } });
    if (!r.matchedCount) return res.status(404).json({ success: false, message: 'Person not found' });
    res.json({ success: true, message: 'Will be in the next Latest info export' });
  } catch (error) {
    console.error('[CRM] syncPerson error:', error);
    res.status(500).json({ success: false, message: 'Could not sync' });
  }
};

/** GET /api/admin/crm/sheet/status */
const sheetStatus = (req, res) => res.json({ success: true, ...require('../../services/sheetSyncService').status() });

/** POST /api/admin/crm/people/:id/sheet-sync — update this person's row in the Google Sheet now */
const sheetSyncPerson = async (req, res) => {
  try {
    const r = await require('../../services/sheetSyncService').syncUsers([req.params.id]);
    res.json({ success: true, rows: r.rows, message: 'Updated in the Google Sheet' });
  } catch (error) {
    console.error('[CRM] sheetSyncPerson error:', error.message);
    res.status(400).json({ success: false, message: error.message || 'Could not update the sheet' });
  }
};

/** POST /api/admin/crm/sheet/push-all — fill / refresh the sheet with every user and customer */
const sheetPushAll = async (req, res) => {
  try {
    const r = await require('../../services/sheetSyncService').pushAll();
    res.json({ success: true, rows: r.rows, message: `${r.rows} people written to the Google Sheet` });
  } catch (error) {
    console.error('[CRM] sheetPushAll error:', error.message);
    res.status(400).json({ success: false, message: error.message || 'Could not write the sheet' });
  }
};

/** POST /api/admin/crm/vendors/:id/sheet-sync — update this vendor's row in the "Vendors" tab */
const sheetSyncVendor = async (req, res) => {
  try {
    const r = await require('../../services/sheetSyncService').syncVendors([req.params.id]);
    res.json({ success: true, rows: r.rows, message: 'Updated in the Google Sheet' });
  } catch (error) {
    console.error('[CRM] sheetSyncVendor error:', error.message);
    res.status(400).json({ success: false, message: error.message || 'Could not update the sheet' });
  }
};

/** POST /api/admin/crm/sheet/push-all-vendors — fill / refresh the "Vendors" tab with every vendor */
const sheetPushAllVendors = async (req, res) => {
  try {
    const r = await require('../../services/sheetSyncService').pushAllVendors();
    res.json({ success: true, rows: r.rows, message: `${r.rows} vendors written to the Google Sheet` });
  } catch (error) {
    console.error('[CRM] sheetPushAllVendors error:', error.message);
    res.status(400).json({ success: false, message: error.message || 'Could not write the sheet' });
  }
};

module.exports = { importPeople, downloadTemplate, exportPeople, markExported, syncPerson, sheetStatus, sheetSyncPerson, sheetPushAll, sheetSyncVendor, sheetPushAllVendors };
