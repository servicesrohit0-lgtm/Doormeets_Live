const mongoose = require('mongoose');
const CrmTag = require('../../models/CrmTag');
const User = require('../../models/User');

/**
 * Tags and priorities the admin makes for the support lists (Admin > Users / Customers).
 * A tag is a free label ("Call back", "Wrong number"); a priority says how urgent the call is
 * ("Hot", "Warm"). Both are created, renamed and removed the same way, so they share this file.
 */

const clean = (v, max = 40) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const KINDS = ['tag', 'priority', 'source', 'city'];
const readKind = (v) => (KINDS.includes(String(v)) ? String(v) : null);
const readColor = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : null);

/** GET /api/admin/crm/tags — both lists in one call, which is what the forms need */
const listTags = async (req, res) => {
  try {
    const all = await CrmTag.find({ isActive: true }).sort({ order: 1, name: 1 }).lean();
    const strip = (t) => ({ _id: t._id, name: t.name, color: t.color, order: t.order });
    res.json({
      success: true,
      data: {
        tags: all.filter((t) => t.kind === 'tag').map(strip),
        priorities: all.filter((t) => t.kind === 'priority').map(strip),
        sources: all.filter((t) => t.kind === 'source').map(strip),
        cities: all.filter((t) => t.kind === 'city').map(strip)
      }
    });
  } catch (error) {
    console.error('[CRM] listTags error:', error);
    res.status(500).json({ success: false, message: 'Failed to load tags' });
  }
};

/** POST /api/admin/crm/tags — also used by the "+ New" box inside the Add User form */
const createTag = async (req, res) => {
  try {
    const name = clean(req.body.name);
    const kind = readKind(req.body.kind);
    if (!name) return res.status(400).json({ success: false, message: 'Enter a name.' });
    if (!kind) return res.status(400).json({ success: false, message: 'Say whether this is a tag, a priority or a source.' });

    const existing = await CrmTag.findOne({ kind, name })
      .collation({ locale: 'en', strength: 2 }).lean();
    if (existing) {
      // already there (maybe in different letters): hand back the existing one instead of an error,
      // so the form can just select it
      if (existing.isActive === false) await CrmTag.updateOne({ _id: existing._id }, { $set: { isActive: true } });
      return res.status(200).json({ success: true, message: `"${existing.name}" already exists.`, data: existing, existed: true });
    }

    const tag = await CrmTag.create({
      name,
      kind,
      color: readColor(req.body.color) || (kind === 'priority' ? '#dc2626' : '#2563eb'),
      order: Number.isFinite(Number(req.body.order)) ? Number(req.body.order) : 0,
      createdBy: req.user?._id || req.user?.id || null
    });
    res.status(201).json({ success: true, message: `"${name}" created.`, data: tag });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'That name is already used.' });
    console.error('[CRM] createTag error:', error);
    res.status(500).json({ success: false, message: 'Could not create it. Please try again.' });
  }
};

/** PUT /api/admin/crm/tags/:id */
const updateTag = async (req, res) => {
  try {
    const set = {};
    if (req.body.name !== undefined) {
      const name = clean(req.body.name);
      if (!name) return res.status(400).json({ success: false, message: 'Name cannot be empty.' });
      set.name = name;
    }
    if (req.body.color !== undefined) {
      const color = readColor(req.body.color);
      if (!color) return res.status(400).json({ success: false, message: 'Pick a valid colour.' });
      set.color = color;
    }
    if (req.body.order !== undefined && Number.isFinite(Number(req.body.order))) set.order = Number(req.body.order);
    if (req.body.isActive !== undefined) set.isActive = req.body.isActive !== false;

    const tag = await CrmTag.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!tag) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Saved.', data: tag });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'That name is already used.' });
    console.error('[CRM] updateTag error:', error);
    res.status(500).json({ success: false, message: 'Could not save. Please try again.' });
  }
};

/** DELETE /api/admin/crm/tags/:id — it is taken off every person who carries it */
const deleteTag = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Not found' });
    const tag = await CrmTag.findById(id).lean();
    if (!tag) return res.status(404).json({ success: false, message: 'Not found' });

    const usedBy = tag.kind === 'priority' ? { 'crm.priority': id } : tag.kind === 'source' ? { 'crm.leadSource': id } : { 'crm.tags': id };
    const inUse = await User.countDocuments(usedBy);
    if (inUse > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        success: false,
        code: 'IN_USE',
        inUse,
        message: `"${tag.name}" is used by ${inUse} ${inUse === 1 ? 'person' : 'people'}. Delete it anyway?`
      });
    }

    if (tag.kind === 'priority') await User.updateMany({ 'crm.priority': id }, { $set: { 'crm.priority': null } });
    else if (tag.kind === 'source') await User.updateMany({ 'crm.leadSource': id }, { $set: { 'crm.leadSource': null } });
    else await User.updateMany({ 'crm.tags': id }, { $pull: { 'crm.tags': id } });
    await CrmTag.deleteOne({ _id: id });

    res.json({ success: true, message: `"${tag.name}" deleted.`, removedFrom: inUse });
  } catch (error) {
    console.error('[CRM] deleteTag error:', error);
    res.status(500).json({ success: false, message: 'Could not delete. Please try again.' });
  }
};

module.exports = { listTags, createTag, updateTag, deleteTag };
