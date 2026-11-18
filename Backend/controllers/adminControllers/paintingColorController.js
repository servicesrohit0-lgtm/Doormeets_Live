const mongoose = require('mongoose');
const PaintColor = require('../../models/PaintColor');
const PaintBrand = require('../../models/PaintBrand');

// Catalog > Painting > Colours: the shades a vendor can pick per wall, per brand.

const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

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
  return { value: { name, code, hex, image: clean(body.image, 500), ratePerSqft: Math.round(rate * 100) / 100, status: body.status !== false, displayOrder: Number(body.displayOrder) || 0 } };
};

// GET /api/admin/painting/colors?brandId=&search=
exports.getColors = async (req, res) => {
  try {
    const q = { isDeleted: false };
    if (OID(req.query.brandId)) q.brandId = OID(req.query.brandId);
    const search = clean(req.query.search, 60);
    if (search) { const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); q.$or = [{ name: rx }, { code: rx }]; }
    const colors = await PaintColor.find(q).sort({ displayOrder: 1, name: 1 }).populate('brandId', 'name').lean();
    res.json({ success: true, data: colors });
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
