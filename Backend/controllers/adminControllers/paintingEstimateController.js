const mongoose = require('mongoose');
const PaintingEstimate = require('../../models/PaintingEstimate');
const Service = require('../../models/Service');
const { isPaintingCategory } = require('../../utils/paintingSurvey');

const validId = (v) => (mongoose.Types.ObjectId.isValid(v) ? String(v) : null);
const num = (v, d = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

// Keep only what the schema knows, with sane defaults. Option/group ids are kept so edits do not break
// anything that points at an option.
const cleanOption = (o) => ({
  ...(validId(o._id) ? { _id: o._id } : {}),
  title: String(o.title || '').trim(),
  tag: String(o.tag || '').trim(),
  description: String(o.description || '').trim(),
  imageUrl: o.imageUrl || '',
  prices: (Array.isArray(o.prices) ? o.prices : [])
    .filter((p) => validId(p.zoneId) && p.price !== '' && p.price !== null && p.price !== undefined)
    .map((p) => ({ zoneId: p.zoneId, price: num(p.price) })),
  isDefault: !!o.isDefault,
  isActive: o.isActive !== false,
  brandId: validId(o.brandId),
  tierId: validId(o.tierId)
});

const cleanGroups = (groups) => (Array.isArray(groups) ? groups : [])
  .filter((g) => String(g.title || '').trim())
  .map((g) => {
    const options = (Array.isArray(g.options) ? g.options : []).filter((o) => String(o.title || '').trim()).map(cleanOption);
    // a single-choice group has exactly one default
    if (!g.multiple && options.length) {
      const first = options.findIndex((o) => o.isDefault);
      options.forEach((o, i) => { o.isDefault = i === (first === -1 ? 0 : first); });
    }
    return {
      ...(validId(g._id) ? { _id: g._id } : {}),
      title: String(g.title).trim(),
      required: g.required !== false,
      multiple: !!g.multiple,
      options
    };
  });

const cleanRooms = (rooms) => (Array.isArray(rooms) ? rooms : [])
  .filter((r) => String(r.name || '').trim())
  .map((r) => ({
    name: String(r.name).trim(),
    roomCode: String(r.roomCode || String(r.name).toUpperCase().replace(/[^A-Z0-9]+/g, '_')).slice(0, 40) || 'ROOM',
    quantity: Math.max(1, Math.round(num(r.quantity, 1))),
    wallCount: Math.max(1, Math.round(num(r.wallCount, 4))),
    hasCeiling: r.hasCeiling !== false,
    scope: ['INTERIOR', 'EXTERIOR', 'BOTH'].includes(r.scope) ? r.scope : 'INTERIOR'
  }));

// GET /api/admin/painting/estimate/:serviceId
exports.getEstimate = async (req, res) => {
  try {
    const serviceId = validId(req.params.serviceId);
    if (!serviceId) return res.status(400).json({ success: false, message: 'Invalid service.' });
    const service = await Service.findById(serviceId).select('title categoryId').lean();
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    const est = await PaintingEstimate.findOne({ serviceId }).lean();
    res.status(200).json({
      success: true,
      data: est || { serviceId, areaSqft: 0, durationHours: 0, groups: [], rooms: [] },
      service: { _id: service._id, title: service.title, isPainting: await isPaintingCategory(service.categoryId) }
    });
  } catch (error) {
    console.error('[PaintingEstimate] get error:', error);
    res.status(500).json({ success: false, message: 'Could not load the estimate setup.' });
  }
};

// PUT /api/admin/painting/estimate/:serviceId
exports.saveEstimate = async (req, res) => {
  try {
    const serviceId = validId(req.params.serviceId);
    if (!serviceId) return res.status(400).json({ success: false, message: 'Invalid service.' });
    const service = await Service.findById(serviceId).select('_id').lean();
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    const body = req.body || {};
    const doc = await PaintingEstimate.findOneAndUpdate(
      { serviceId },
      { $set: { areaSqft: num(body.areaSqft), durationHours: num(body.durationHours), groups: cleanGroups(body.groups), rooms: cleanRooms(body.rooms) } },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
    ).lean();
    res.status(200).json({ success: true, message: 'Estimate saved', data: doc });
  } catch (error) {
    console.error('[PaintingEstimate] save error:', error);
    res.status(500).json({ success: false, message: 'Could not save the estimate setup.' });
  }
};

// POST /api/admin/painting/estimate/:serviceId/copy-from/:fromServiceId
// Copies the option groups (and survey rooms if asked) of another service so a "Paint type" group is built once.
exports.copyEstimate = async (req, res) => {
  try {
    const serviceId = validId(req.params.serviceId);
    const fromId = validId(req.params.fromServiceId);
    if (!serviceId || !fromId || serviceId === fromId) return res.status(400).json({ success: false, message: 'Pick another service to copy from.' });
    const from = await PaintingEstimate.findOne({ serviceId: fromId }).lean();
    if (!from) return res.status(404).json({ success: false, message: 'That service has no estimate setup yet.' });
    // new ids for groups/options (the source ids stay with the source)
    const groups = cleanGroups((from.groups || []).map((g) => ({ ...g, _id: undefined, options: (g.options || []).map((o) => ({ ...o, _id: undefined })) })));
    const set = { groups };
    if (req.query.rooms === 'true') set.rooms = cleanRooms(from.rooms);
    const doc = await PaintingEstimate.findOneAndUpdate({ serviceId }, { $set: set }, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
    res.status(200).json({ success: true, message: 'Copied', data: doc });
  } catch (error) {
    console.error('[PaintingEstimate] copy error:', error);
    res.status(500).json({ success: false, message: 'Could not copy the estimate setup.' });
  }
};
