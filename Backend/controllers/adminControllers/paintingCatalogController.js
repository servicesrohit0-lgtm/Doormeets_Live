const PaintApplicationMethod = require('../../models/PaintApplicationMethod');
const ExteriorPaint = require('../../models/ExteriorPaint');
const PaintBrand = require('../../models/PaintBrand');
const { normalizePacks } = require('../../utils/paintingMaterials');

/**
 * Catalog > Painting > Rates, two lists the admin owns:
 *   application methods  how the paint goes on (Roller, Spray ...) — the "main category" of a quote
 *   exterior paints      the paints used on the outside of a building, with their own labour rate
 * Both are soft-deleted, so a quotation made earlier keeps the names and rates it was priced with.
 */

const rate = (v, label) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be 0 or more.`);
  return Math.round(n * 100) / 100;
};

const fail = (res, error, fallback) => {
  const bad = /must be 0 or more|is required|already/.test(error.message);
  if (!bad) console.error(fallback, error);
  return res.status(bad ? 400 : 500).json({ success: false, message: bad ? error.message : fallback });
};

// ── Application methods (Roller / Spray ...) ─────────────────────────────────

// GET /api/admin/painting/application-methods
exports.getApplicationMethods = async (req, res) => {
  try {
    const data = await PaintApplicationMethod.find({ isDeleted: false }).sort({ displayOrder: 1, name: 1 }).lean();
    res.json({ success: true, data });
  } catch (error) {
    fail(res, error, 'Failed to load the application methods');
  }
};

// POST /api/admin/painting/application-methods
exports.createApplicationMethod = async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) throw new Error('A name is required.');
    const clash = await PaintApplicationMethod.findOne({ name: new RegExp(`^${name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i'), isDeleted: false }).select('_id').lean();
    if (clash) throw new Error(`"${name}" already exists.`);
    const data = await PaintApplicationMethod.create({
      name,
      description: String(req.body?.description || '').trim(),
      status: req.body?.status !== false,
      displayOrder: Number(req.body?.displayOrder) || 0,
      createdBy: req.user?._id || null,
      updatedBy: req.user?._id || null
    });
    res.status(201).json({ success: true, message: 'Added', data });
  } catch (error) {
    fail(res, error, 'Failed to add the application method');
  }
};

// PUT /api/admin/painting/application-methods/:id
exports.updateApplicationMethod = async (req, res) => {
  try {
    const set = { updatedBy: req.user?._id || null };
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) throw new Error('A name is required.');
      const clash = await PaintApplicationMethod.findOne({
        name: new RegExp(`^${name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i'), isDeleted: false, _id: { $ne: req.params.id }
      }).select('_id').lean();
      if (clash) throw new Error(`"${name}" already exists.`);
      set.name = name;
    }
    if (req.body?.description !== undefined) set.description = String(req.body.description || '').trim();
    if (req.body?.status !== undefined) set.status = req.body.status !== false;
    if (req.body?.displayOrder !== undefined) set.displayOrder = Number(req.body.displayOrder) || 0;
    const data = await PaintApplicationMethod.findOneAndUpdate({ _id: req.params.id, isDeleted: false }, set, { new: true });
    if (!data) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Saved', data });
  } catch (error) {
    fail(res, error, 'Failed to save the application method');
  }
};

// DELETE /api/admin/painting/application-methods/:id — soft delete, and it stops being offered on any brand
exports.deleteApplicationMethod = async (req, res) => {
  try {
    const found = await PaintApplicationMethod.findOneAndUpdate(
      { _id: req.params.id, isDeleted: false },
      { isDeleted: true, updatedBy: req.user?._id || null },
      { new: true }
    );
    if (!found) return res.status(404).json({ success: false, message: 'Not found' });
    await PaintBrand.updateMany({ isDeleted: false }, { $pull: { applicationMethodIds: found._id } });
    res.json({ success: true, message: 'Deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete the application method');
  }
};

// ── Exterior paints ─────────────────────────────────────────────────────────

// GET /api/admin/painting/exterior-paints
exports.getExteriorPaints = async (req, res) => {
  try {
    const data = await ExteriorPaint.find({ isDeleted: false }).sort({ displayOrder: 1, name: 1 }).lean();
    res.json({ success: true, data });
  } catch (error) {
    fail(res, error, 'Failed to load the exterior paints');
  }
};

const exteriorColors = (input) => {
  const codes = new Set();
  return (Array.isArray(input) ? input : []).slice(0, 200).map((c) => {
    const name = String(c?.name || '').trim();
    const code = String(c?.code || '').trim();
    if (!name || !code) throw new Error('A colour name and code is required.');
    if (codes.has(code.toLowerCase())) throw new Error(`The colour code "${code}" is already added to this paint.`);
    codes.add(code.toLowerCase());
    return {
      ...(c._id ? { _id: c._id } : {}), // kept, so quotations and the vendor app go on pointing at the same shade
      name, code, hex: String(c.hex || '').trim(), image: String(c.image || ''),
      ratePerSqft: rate(c.ratePerSqft || 0, 'Colour extra per sq ft'), status: c.status !== false
    };
  });
};

const exteriorPayload = (body, forCreate) => {
  const out = {};
  if (forCreate || body?.name !== undefined) {
    const name = String(body?.name || '').trim();
    if (!name) throw new Error('A name is required.');
    out.name = name;
  }
  if (forCreate || body?.description !== undefined) out.description = String(body?.description || '').trim();
  if (forCreate || body?.ratePerSqft !== undefined) out.ratePerSqft = rate(body?.ratePerSqft || 0, 'Paint rate per sq ft');
  if (forCreate || body?.labourRatePerSqft !== undefined) out.labourRatePerSqft = rate(body?.labourRatePerSqft || 0, 'Labour rate per sq ft');
  if (forCreate || body?.packs !== undefined) out.packs = normalizePacks(body?.packs);
  if (forCreate || body?.colors !== undefined) out.colors = exteriorColors(body?.colors);
  if (forCreate || body?.status !== undefined) out.status = body?.status !== false;
  if (forCreate || body?.displayOrder !== undefined) out.displayOrder = Number(body?.displayOrder) || 0;
  return out;
};

// POST /api/admin/painting/exterior-paints
exports.createExteriorPaint = async (req, res) => {
  try {
    const payload = exteriorPayload(req.body, true);
    const clash = await ExteriorPaint.findOne({ name: new RegExp(`^${payload.name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i'), isDeleted: false }).select('_id').lean();
    if (clash) throw new Error(`"${payload.name}" already exists.`);
    const data = await ExteriorPaint.create({ ...payload, createdBy: req.user?._id || null, updatedBy: req.user?._id || null });
    res.status(201).json({ success: true, message: 'Added', data });
  } catch (error) {
    fail(res, error, 'Failed to add the exterior paint');
  }
};

// PUT /api/admin/painting/exterior-paints/:id
exports.updateExteriorPaint = async (req, res) => {
  try {
    const payload = exteriorPayload(req.body, false);
    if (payload.name) {
      const clash = await ExteriorPaint.findOne({
        name: new RegExp(`^${payload.name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i'), isDeleted: false, _id: { $ne: req.params.id }
      }).select('_id').lean();
      if (clash) throw new Error(`"${payload.name}" already exists.`);
    }
    const data = await ExteriorPaint.findOneAndUpdate({ _id: req.params.id, isDeleted: false }, { ...payload, updatedBy: req.user?._id || null }, { new: true });
    if (!data) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Saved', data });
  } catch (error) {
    fail(res, error, 'Failed to save the exterior paint');
  }
};

// DELETE /api/admin/painting/exterior-paints/:id — soft delete (old quotations keep their rates)
exports.deleteExteriorPaint = async (req, res) => {
  try {
    const found = await ExteriorPaint.findOneAndUpdate({ _id: req.params.id, isDeleted: false }, { isDeleted: true, updatedBy: req.user?._id || null }, { new: true });
    if (!found) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete the exterior paint');
  }
};
