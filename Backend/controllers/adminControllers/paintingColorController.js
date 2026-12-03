const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const PaintColor = require('../../models/PaintColor');
const PaintBrand = require('../../models/PaintBrand');
const ExteriorPaint = require('../../models/ExteriorPaint');

// Catalog > Painting > Colours: the shades a vendor can pick per wall, per brand.

const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const FALSY_STATUS = new Set(['0', 'no', 'false', 'hidden', 'inactive', 'off']);
const readStatus = (v) => (typeof v === 'string' ? !FALSY_STATUS.has(v.trim().toLowerCase()) : v !== false);

const read = (body) => {
  const name = clean(body.name, 80);
  const code = clean(body.code, 40);
  let hex = clean(body.hex, 9);
  if (hex && !HEX.test(hex)) return { error: 'The swatch colour must be a hex value like #D7C4B0.' };
  if (hex && !hex.startsWith('#')) hex = `#${hex}`;
  const rate = Number(body.ratePerSqft === '' || body.ratePerSqft === undefined ? 0 : body.ratePerSqft);
  if (!name) return { error: 'Enter the colour name.' };
  if (!code) return { error: 'Enter the colour code.' };
  if (!Number.isFinite(rate) || rate < 0) return { error: 'Extra rate must be 0 or more.' };
  return { value: { name, code, hex, image: clean(body.image, 500), ratePerSqft: Math.round(rate * 100) / 100, status: readStatus(body.status), displayOrder: Number(body.displayOrder) || 0 } };
};

// GET /api/admin/painting/colors?brandId=&search=
exports.getColors = async (req, res) => {
  try {
    const q = { isDeleted: false };
    if (OID(req.query.brandId)) q.brandId = OID(req.query.brandId);
    const search = clean(req.query.search, 60);
    if (search) { const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); q.$or = [{ name: rx }, { code: rx }]; }
    const colors = await PaintColor.find(q).sort({ displayOrder: 1, name: 1 }).populate('brandId', 'name isDeleted').lean();
    // a colour whose brand was later deleted (or re-created under the same name) is orphaned: it still
    // works on old quotations, but should not show as its own broken-looking group in the admin list
    res.json({ success: true, data: colors.filter((c) => c.brandId && !c.brandId.isDeleted) });
  } catch (error) {
    console.error('Error fetching paint colours:', error);
    res.status(500).json({ success: false, message: 'Failed to load colours' });
  }
};

exports.createColor = async (req, res) => {
  try {
    const brandId = OID(req.body.brandId);
    if (!brandId || !(await PaintBrand.exists({ _id: brandId, isDeleted: false }))) return res.status(400).json({ success: false, message: 'Pick the brand this colour belongs to.' });
    const { value, error } = read(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    if (await PaintColor.exists({ brandId, code: new RegExp(`^${value.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), isDeleted: false })) {
      return res.status(409).json({ success: false, message: 'This brand already has a colour with that code.' });
    }
    const color = await PaintColor.create({ ...value, brandId });
    res.status(201).json({ success: true, message: 'Colour added', data: color });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'This brand already has a colour with that code.' });
    console.error('Error creating paint colour:', error);
    res.status(500).json({ success: false, message: 'Could not add the colour' });
  }
};

exports.updateColor = async (req, res) => {
  try {
    const color = OID(req.params.id) ? await PaintColor.findOne({ _id: req.params.id, isDeleted: false }) : null;
    if (!color) return res.status(404).json({ success: false, message: 'Colour not found' });
    const { value, error } = read({ ...color.toObject(), ...req.body });
    if (error) return res.status(400).json({ success: false, message: error });
    Object.assign(color, value);
    await color.save();
    res.json({ success: true, message: 'Colour saved', data: color });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'This brand already has a colour with that code.' });
    console.error('Error updating paint colour:', error);
    res.status(500).json({ success: false, message: 'Could not save the colour' });
  }
};

// ── Excel / CSV bulk upload (Catalog > Painting > Colours > Bulk upload) ───────
// Same two-step pattern as the CRM import: a preview run that only reads and reports what would
// happen, and a commit run that saves it. Nothing is written until the admin has seen the preview.

const IMPORT_MAX_ROWS = 2000;

const IMPORT_COLUMNS = [
  { key: 'type', label: 'Type', required: true, aliases: ['type', 'interior/exterior', 'interior or exterior', 'inside/outside'] },
  { key: 'brand', label: 'Brand / Exterior Paint', required: true, aliases: ['brand', 'brand name', 'paint brand', 'exterior paint', 'exterior paint name', 'paint name', 'paint', 'brand / exterior paint', 'brand/exterior paint'] },
  { key: 'name', label: 'Colour Name', required: true, aliases: ['colour name', 'color name', 'name', 'shade', 'shade name'] },
  { key: 'code', label: 'Colour Code', required: true, aliases: ['colour code', 'color code', 'code', 'shade no', 'shade code'] },
  { key: 'hex', label: 'Hex', aliases: ['hex', 'hex code', 'swatch colour', 'swatch color', 'colour'] },
  { key: 'ratePerSqft', label: 'Extra Rate per sqft', aliases: ['extra rate per sqft', 'extra rate', 'rate per sqft', 'rate', 'extra ₹/sq ft', 'extra charge'] },
  { key: 'status', label: 'Status', aliases: ['status', 'show to vendors', 'active'] }
];

const importHeaderKey = (text) => {
  const t = String(text ?? '').toLowerCase().replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
  return IMPORT_COLUMNS.find((c) => c.aliases.includes(t))?.key || null;
};

// Interior = PaintColor under a PaintBrand (as before). Exterior = a colour embedded in ExteriorPaint.colors.
const TYPE_ALIASES = { interior: 'interior', inside: 'interior', in: 'interior', int: 'interior', exterior: 'exterior', outside: 'exterior', out: 'exterior', ext: 'exterior' };
const normalizeType = (v) => {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return { type: 'interior' };
  if (TYPE_ALIASES[t]) return { type: TYPE_ALIASES[t] };
  return { error: `Type "${v}" — write Interior or Exterior.` };
};

const parseCsvGrid = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^﻿/, '');
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') { if (body[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
      else cell += ch;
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

const importCellText = (value) => {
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

const readColorSheet = async (file) => {
  const isCsv = /\.csv$/i.test(file.originalname || '') || file.mimetype === 'text/csv';
  let grid;
  if (isCsv) {
    grid = parseCsvGrid(file.buffer.toString('utf8'));
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const sheet = wb.worksheets[0];
    if (!sheet) throw new Error('The file has no sheet in it.');
    grid = [];
    sheet.eachRow({ includeEmpty: false }, (r) => {
      const values = [];
      r.eachCell({ includeEmpty: true }, (c, i) => { values[i - 1] = importCellText(c.value); });
      if (values.some((v) => String(v ?? '').trim() !== '')) grid.push(values);
    });
  }
  if (!grid.length) throw new Error('The file is empty.');

  const headerRow = grid[0].map(importHeaderKey);
  const recognised = headerRow.filter(Boolean);
  if (!recognised.includes('brand') || !recognised.includes('name') || !recognised.includes('code')) {
    throw new Error('The sheet needs "Brand", "Colour Name" and "Colour Code" columns. Download the sample file and use its headings.');
  }
  if (!recognised.includes('type')) {
    throw new Error('The sheet needs a "Type" column (Interior or Exterior). Download the sample file and use its headings.');
  }

  const rows = grid.slice(1, IMPORT_MAX_ROWS + 1).map((cells, i) => {
    const row = { _line: i + 2 };
    headerRow.forEach((key, col) => { if (key) row[key] = String(cells[col] ?? '').trim(); });
    return row;
  });
  return { rows, ignored: grid[0].filter((_, i) => !headerRow[i]).map((h) => String(h).trim()).filter(Boolean), truncated: grid.length - 1 > IMPORT_MAX_ROWS };
};

/**
 * Checks one sheet row against its Type (Interior/Exterior) and its brand / exterior paint
 * (looked up by name within that type), and says what would happen.
 */
const planColorRow = (row, look, seen) => {
  const problems = [];
  const typed = normalizeType(row.type);
  if (typed.error) problems.push(typed.error);
  const kind = typed.type || 'interior';

  const brandName = clean(row.brand, 80);
  let entity = null;
  if (!brandName) problems.push(kind === 'exterior' ? 'no exterior paint name' : 'no brand');
  else {
    entity = (kind === 'exterior' ? look.exteriorByName : look.brandByName).get(brandName.toLowerCase());
    if (!entity) problems.push(kind === 'exterior' ? `exterior paint "${row.brand}" does not exist` : `brand "${row.brand}" does not exist`);
  }

  const { value, error } = read(row);
  if (error) problems.push(error);

  const plan = { line: row._line, kind, brandName, brandId: entity?._id || null, name: value?.name || clean(row.name, 80), code: value?.code || clean(row.code, 40), problems };
  if (!entity || error) { plan.action = 'skip'; return plan; }

  const codeLower = value.code.toLowerCase();
  const seenKey = `${kind}:${entity._id}`;
  const seenSet = seen.get(seenKey) || new Map();
  if (seenSet.has(codeLower)) problems.push(`the same code is on line ${seenSet.get(codeLower)} for this ${kind === 'exterior' ? 'paint' : 'brand'}`);
  else seenSet.set(codeLower, row._line);
  seen.set(seenKey, seenSet);

  const existingMap = kind === 'exterior' ? look.existingByExterior.get(String(entity._id)) : look.existingByBrand.get(String(entity._id));
  const existing = existingMap?.get(codeLower) || null;
  plan.existing = existing;
  plan.value = value;
  plan.action = problems.length ? 'skip' : (existing ? 'update' : 'create');
  return plan;
};

/** POST /api/admin/painting/colors/import?mode=preview|commit (multipart: file) */
exports.importColors = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose an Excel (.xlsx) or CSV file first.' });
    const commit = String(req.query.mode) === 'commit';

    let sheet;
    try {
      sheet = await readColorSheet(req.file);
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!sheet.rows.length) return res.status(400).json({ success: false, message: 'The file has headings but no rows.' });

    const [brands, exteriors] = await Promise.all([
      PaintBrand.find({ isDeleted: false }).select('name').lean(),
      ExteriorPaint.find({ isDeleted: false }).select('name colors').lean()
    ]);
    const brandByName = new Map(brands.map((b) => [b.name.toLowerCase(), b]));
    const exteriorByName = new Map(exteriors.map((e) => [e.name.toLowerCase(), e]));

    const existingColors = await PaintColor.find({ isDeleted: false }).select('brandId code').lean();
    const existingByBrand = new Map();
    existingColors.forEach((c) => {
      const k = String(c.brandId);
      if (!existingByBrand.has(k)) existingByBrand.set(k, new Map());
      existingByBrand.get(k).set(c.code.toLowerCase(), c);
    });

    const existingByExterior = new Map();
    exteriors.forEach((e) => {
      const m = new Map();
      (e.colors || []).forEach((c) => m.set(c.code.toLowerCase(), c));
      existingByExterior.set(String(e._id), m);
    });

    const look = { brandByName, exteriorByName, existingByBrand, existingByExterior };
    const seen = new Map();
    const plans = sheet.rows.map((r) => planColorRow(r, look, seen));

    const summary = {
      rows: plans.length,
      create: plans.filter((p) => p.action === 'create').length,
      update: plans.filter((p) => p.action === 'update').length,
      skip: plans.filter((p) => p.action === 'skip').length,
      ignoredColumns: sheet.ignored,
      truncated: sheet.truncated
    };

    const preview = plans.slice(0, 50).map((p) => ({
      line: p.line, type: p.kind, brand: p.brandName, name: p.name, code: p.code, action: p.action, problems: p.problems
    }));
    const problemRows = plans.filter((p) => p.problems.length).slice(0, 200)
      .map((p) => ({ line: p.line, name: p.name, code: p.code, problems: p.problems }));

    if (!commit) {
      return res.json({ success: true, mode: 'preview', data: { summary, preview, problemRows } });
    }

    // ── commit ──
    let created = 0;
    let updated = 0;
    const failures = [];
    for (const p of plans) {
      if (p.action === 'skip') continue;
      try {
        if (p.kind === 'exterior') {
          const { name, code, hex, ratePerSqft, status } = p.value;
          if (p.action === 'update') {
            const esc = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            await ExteriorPaint.updateOne(
              { _id: p.brandId, 'colors.code': { $regex: new RegExp(`^${esc}$`, 'i') } },
              { $set: { 'colors.$.name': name, 'colors.$.hex': hex, 'colors.$.ratePerSqft': ratePerSqft, 'colors.$.status': status } }
            );
            updated += 1;
          } else {
            await ExteriorPaint.updateOne({ _id: p.brandId }, { $push: { colors: { name, code, hex, image: '', ratePerSqft, status } } });
            created += 1;
          }
        } else if (p.action === 'update') {
          const { name, code, hex, ratePerSqft, status } = p.value;
          await PaintColor.updateOne({ _id: p.existing._id }, { $set: { name, code, hex, ratePerSqft, status } });
          updated += 1;
        } else {
          await PaintColor.create({ ...p.value, brandId: p.brandId });
          created += 1;
        }
      } catch (err) {
        failures.push({ line: p.line, name: p.name, code: p.code, problems: [err?.code === 11000 ? 'duplicate code for this brand' : (err.message || 'could not be saved')] });
      }
    }

    res.json({
      success: true,
      mode: 'commit',
      message: `${created} added, ${updated} updated, ${summary.skip + failures.length} skipped.`,
      data: { summary: { ...summary, created, updated, failed: failures.length }, problemRows: [...problemRows, ...failures].slice(0, 200) }
    });
  } catch (error) {
    console.error('Error importing paint colours:', error);
    res.status(500).json({ success: false, message: 'Could not read the file. Please check it and try again.' });
  }
};

const styleImportHeader = (sheet, widths) => {
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
  sheet.getRow(1).height = 22;
  sheet.columns.forEach((c, i) => { c.width = widths[i] || 18; });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
};

/** GET /api/admin/painting/colors/template — sample file, with this account's real brand / exterior paint names */
exports.downloadColorTemplate = async (req, res) => {
  try {
    const [brands, exteriors] = await Promise.all([
      PaintBrand.find({ isDeleted: false }).select('name').sort({ displayOrder: 1, name: 1 }).lean(),
      ExteriorPaint.find({ isDeleted: false }).select('name').sort({ displayOrder: 1, name: 1 }).lean()
    ]);
    const brandNames = brands.map((b) => b.name);
    const exteriorNames = exteriors.map((e) => e.name);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Doormeets Admin';
    const sheet = wb.addWorksheet('Colours');
    sheet.columns = IMPORT_COLUMNS.map((c) => ({ header: c.required ? `${c.label}*` : c.label, key: c.key }));
    styleImportHeader(sheet, [12, 20, 22, 16, 14, 20, 14]);
    sheet.addRow({ type: 'Interior', brand: brandNames[0] || 'Asian Paints', name: 'Desert Sand', code: 'L123', hex: '#D7C4B0', ratePerSqft: 0, status: 'Yes' });
    sheet.addRow({ type: 'Interior', brand: brandNames[0] || 'Asian Paints', name: 'Royal Gold', code: 'L125', hex: '#D4AF37', ratePerSqft: 5, status: 'Yes' });
    sheet.addRow({ type: 'Exterior', brand: exteriorNames[0] || 'Weather Shield', name: 'Storm Grey', code: 'E201', hex: '#8E8E8E', ratePerSqft: 0, status: 'Yes' });
    sheet.getRow(2).font = { italic: true, color: { argb: 'FF9CA3AF' } };
    sheet.getRow(3).font = { italic: true, color: { argb: 'FF9CA3AF' } };
    sheet.getRow(4).font = { italic: true, color: { argb: 'FF9CA3AF' } };

    const help = wb.addWorksheet('How to fill');
    help.columns = [{ header: 'Column', key: 'c' }, { header: 'What to write', key: 'w' }];
    styleImportHeader(help, [26, 90]);
    [
      ['Type*', 'Interior or Exterior. Interior = a colour for a wall / room (per brand). Exterior = a colour for the outside of a building (per exterior paint). This decides where the colour is added.'],
      ['Brand / Exterior Paint*', `For Interior, a brand from Catalog > Painting > Brands — you have: ${brandNames.join(', ') || '(no brands yet)'}. For Exterior, an exterior paint from Catalog > Painting > Exterior Paints — you have: ${exteriorNames.join(', ') || '(none yet)'}. Must match exactly.`],
      ['Colour Name*', 'e.g. Desert Sand. Required.'],
      ['Colour Code*', 'The brand\'s shade number, or a hex like #D7C4B0. Required. Must be unique within that brand / exterior paint.'],
      ['Hex', 'The swatch colour shown if there is no photo. Optional.'],
      ['Extra Rate per sqft', 'Extra ₹ charged per sq ft of wall for this shade. Leave blank or 0 for an ordinary shade.'],
      ['Status', 'Yes / No — whether vendors can pick it. Leave blank for Yes.'],
      ['', ''],
      ['Already added?', 'A row whose Type + Brand/Exterior Paint + Colour Code matches one already saved updates that colour instead of adding it twice.'],
      ['Row limit', `${IMPORT_MAX_ROWS} rows per file.`]
    ].forEach(([c, w]) => help.addRow({ c, w }));
    help.getColumn('w').alignment = { wrapText: true, vertical: 'top' };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="doormeets-paint-colors-template.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Error building paint colour template:', error);
    res.status(500).json({ success: false, message: 'Could not build the sample file' });
  }
};

exports.deleteColor = async (req, res) => {
  try {
    const r = OID(req.params.id) ? await PaintColor.updateOne({ _id: req.params.id }, { $set: { isDeleted: true, status: false } }) : null;
    if (!r?.matchedCount) return res.status(404).json({ success: false, message: 'Colour not found' });
    res.json({ success: true, message: 'Colour removed (quotations that already used it keep it)' });
  } catch (error) {
    console.error('Error deleting paint colour:', error);
    res.status(500).json({ success: false, message: 'Could not remove the colour' });
  }
};
