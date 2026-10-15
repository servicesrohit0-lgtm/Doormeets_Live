const { syncAllPaintingServices } = require('../../utils/paintingSurvey');
const PropertyTemplate = require('../../models/PropertyTemplate');
const PaintingConsultation = require('../../models/PaintingConsultation');

// '2 BHK', '2bhk', ' 2-BHK ' all mean the same property type.
const normalizePropertyType = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
exports.normalizePropertyType = normalizePropertyType;

const makeCode = (name) => {
  const base = String(name || 'TEMPLATE').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'TEMPLATE';
  return `${base}_${Date.now().toString(36).toUpperCase()}`;
};

const DESIGN_TEXT_KEYS = ['bannerImage', 'detailsBadgeText', 'overviewTitle', 'whyChooseTitle', 'inclusionsTitle', 'howItWorksTitle', 'infoNoteText', 'bottomBarTitle', 'bottomBarSubtitle', 'bottomBarButtonLabel'];
// Keep only the known design fields, trimmed and bounded, so the customer page can trust them.
const cleanPageDesign = (d) => {
  if (!d || typeof d !== 'object') return undefined;
  const out = {};
  DESIGN_TEXT_KEYS.forEach((k) => { if (typeof d[k] === 'string') out[k] = d[k].trim().slice(0, 500); });
  const list = (arr, max, fn) => (Array.isArray(arr) ? arr.slice(0, max).map(fn).filter(Boolean) : undefined);
  const inc = list(d.inclusions, 12, (x) => (String(x || '').trim().slice(0, 120) || null));
  if (inc) out.inclusions = inc;
  const steps = list(d.workflowSteps, 8, (x) => (x && String(x.title || '').trim() ? { title: String(x.title).trim().slice(0, 120), description: String(x.description || '').trim().slice(0, 300) } : null));
  if (steps) out.workflowSteps = steps;
  const props = list(d.valueProps, 6, (x) => (x && String(x.title || '').trim() ? { icon: String(x.icon || 'verified').slice(0, 40), title: String(x.title).trim().slice(0, 120), description: String(x.description || '').trim().slice(0, 300) } : null));
  if (props) out.valueProps = props;
  return out;
};

// Clean one admin-entered room line: drop blanks, clamp numbers, derive the code from the name.
const cleanRooms = (rooms) => {
  if (!Array.isArray(rooms)) return undefined;
  return rooms
    .filter((r) => r && String(r.name || '').trim())
    .map((r) => {
      const name = String(r.name).trim();
      return {
        name,
        roomCode: r.roomCode || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'ROOM',
        required: !!r.required,
        quantity: Math.min(20, Math.max(1, parseInt(r.quantity, 10) || 1)),
        wallCount: Math.min(12, Math.max(1, parseInt(r.wallCount, 10) || 4)),
        hasCeiling: !!r.hasCeiling,
        scope: ['EXTERIOR', 'BOTH'].includes(r.scope) ? r.scope : 'INTERIOR',
        features: Array.isArray(r.features) ? r.features : []
      };
    });
};

// GET /api/admin/painting/templates
exports.getTemplates = async (req, res) => {
  try {
    const { search, category, status, sortBy } = req.query;
    const query = {};

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }

    if (category && category !== 'ALL') {
      query.category = category;
    }

    if (status && status !== 'ALL') {
      query.status = status;
    } else {
      query.status = { $ne: 'ARCHIVED' }; // Exclude soft deleted by default
    }

    let sort = { displayOrder: 1, createdAt: -1 };
    if (sortBy === 'NEWEST') sort = { createdAt: -1 };
    if (sortBy === 'OLDEST') sort = { createdAt: 1 };
    if (sortBy === 'NAME_ASC') sort = { name: 1 };
    if (sortBy === 'NAME_DESC') sort = { name: -1 };

    const templates = await PropertyTemplate.find(query).sort(sort);

    res.status(200).json({
      success: true,
      count: templates.length,
      data: templates
    });
  } catch (error) {
    console.error('Error fetching property templates:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch templates', error: error.message });
  }
};

// GET /api/admin/painting/templates/:id
exports.getTemplateById = async (req, res) => {
  try {
    const template = await PropertyTemplate.findById(req.params.id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }
    res.status(200).json({ success: true, data: template });
  } catch (error) {
    console.error('Error fetching template details:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch template details', error: error.message });
  }
};

// POST /api/admin/painting/templates
exports.createTemplate = async (req, res) => {
  try {
    const { name, description, category, displayOrder, isDefault, defaultScope, roomLibrary, featureLibrary, exteriorZones, propertyType, status, thumbnailUrl } = req.body;
    const pageDesign = cleanPageDesign(req.body.pageDesign);
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Template name is required' });
    }
    const code = req.body.code && String(req.body.code).trim() ? String(req.body.code).trim() : makeCode(name);
    const rooms = cleanRooms(req.body.rooms);

    const existing = await PropertyTemplate.findOne({ $or: [{ name }, { code }] });
    if (existing) {
      return res.status(400).json({ success: false, message: 'A template with this name or code already exists' });
    }

    // Set other templates as not default if this one is marked default
    if (isDefault) {
      await PropertyTemplate.updateMany({}, { isDefault: false });
    }

    const template = await PropertyTemplate.create({
      name,
      code,
      propertyType: propertyType || '',
      ...(['DRAFT', 'PUBLISHED'].includes(status) ? { status } : {}),
      thumbnailUrl: thumbnailUrl || '',
      pageDesign: pageDesign || {},
      description,
      category,
      displayOrder: displayOrder || 0,
      isDefault: isDefault || false,
      defaultScope: defaultScope || 'BOTH',
      roomLibrary: roomLibrary || [],
      featureLibrary: featureLibrary || [],
      rooms: rooms || [],
      exteriorZones: exteriorZones || [],
      version: 1,
      versions: [{
        version: 1,
        rooms: rooms || [],
        exteriorZones: exteriorZones || [],
        changedBy: req.user?.id,
        changeSummary: 'Initial blueprint creation',
        createdAt: new Date()
      }]
    });

    res.status(201).json({
      success: true,
      message: 'Property template created successfully',
      data: template
    });
  } catch (error) {
    console.error('Error creating property template:', error);
    res.status(500).json({ success: false, message: 'Failed to create template', error: error.message });
  }
};

// PUT /api/admin/painting/templates/:id
exports.updateTemplate = async (req, res) => {
  try {
    const { name, code, description, category, displayOrder, isDefault, defaultScope, roomLibrary, featureLibrary, exteriorZones, status, propertyType, thumbnailUrl, changeSummary } = req.body;
    const pageDesign = cleanPageDesign(req.body.pageDesign);
    const rooms = cleanRooms(req.body.rooms);

    const template = await PropertyTemplate.findById(req.params.id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    if (isDefault && !template.isDefault) {
      await PropertyTemplate.updateMany({ _id: { $ne: template._id } }, { isDefault: false });
    }

    // If template is PUBLISHED, we should increment its version if rooms/exterior change
    let shouldIncrementVersion = false;
    if (template.status === 'PUBLISHED' && (rooms || exteriorZones)) {
      shouldIncrementVersion = true;
    }

    const updatedData = {
      name: name || template.name,
      code: code || template.code,
      description: description !== undefined ? description : template.description,
      category: category || template.category,
      displayOrder: displayOrder !== undefined ? displayOrder : template.displayOrder,
      isDefault: isDefault !== undefined ? isDefault : template.isDefault,
      defaultScope: defaultScope || template.defaultScope,
      roomLibrary: roomLibrary || template.roomLibrary,
      featureLibrary: featureLibrary || template.featureLibrary,
      propertyType: propertyType !== undefined ? propertyType : template.propertyType,
      thumbnailUrl: thumbnailUrl !== undefined ? thumbnailUrl : template.thumbnailUrl,
      pageDesign: pageDesign !== undefined ? pageDesign : template.pageDesign,
      status: status || template.status
    };

    if (rooms) updatedData.rooms = rooms;
    if (exteriorZones) updatedData.exteriorZones = exteriorZones;

    if (shouldIncrementVersion) {
      updatedData.version = template.version + 1;
      template.versions.push({
        version: updatedData.version,
        rooms: rooms || template.rooms,
        exteriorZones: exteriorZones || template.exteriorZones,
        changedBy: req.user?.id,
        changeSummary: changeSummary || `Updated template version to ${updatedData.version}`,
        createdAt: new Date()
      });
      updatedData.versions = template.versions;
    }

    const updatedTemplate = await PropertyTemplate.findByIdAndUpdate(req.params.id, updatedData, { new: true });
    syncAllPaintingServices().catch((e) => console.error('[Painting] service sync failed:', e.message));

    res.status(200).json({
      success: true,
      message: 'Property template updated successfully',
      data: updatedTemplate
    });
  } catch (error) {
    console.error('Error updating property template:', error);
    res.status(500).json({ success: false, message: 'Failed to update template', error: error.message });
  }
};

// POST /api/admin/painting/templates/:id/duplicate
exports.duplicateTemplate = async (req, res) => {
  try {
    const template = await PropertyTemplate.findById(req.params.id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    const randomSuffix = Math.floor(100 + Math.random() * 900);
    const newName = `${template.name} (Copy) ${randomSuffix}`;
    const newCode = `${template.code}_COPY_${randomSuffix}`;

    const duplicated = await PropertyTemplate.create({
      name: newName,
      code: newCode,
      description: template.description,
      category: template.category,
      displayOrder: template.displayOrder + 1,
      isDefault: false,
      defaultScope: template.defaultScope,
      roomLibrary: template.roomLibrary,
      featureLibrary: template.featureLibrary,
      rooms: template.rooms,
      exteriorZones: template.exteriorZones,
      version: 1,
      versions: [{
        version: 1,
        rooms: template.rooms,
        exteriorZones: template.exteriorZones,
        changedBy: req.user?.id,
        changeSummary: `Cloned from ${template.name} (v${template.version})`,
        createdAt: new Date()
      }]
    });

    res.status(201).json({
      success: true,
      message: 'Property template duplicated successfully',
      data: duplicated
    });
  } catch (error) {
    console.error('Error duplicating property template:', error);
    res.status(500).json({ success: false, message: 'Failed to duplicate template', error: error.message });
  }
};

// DELETE /api/admin/painting/templates/:id
exports.deleteTemplate = async (req, res) => {
  try {
    const template = await PropertyTemplate.findById(req.params.id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    // Soft delete by setting status to ARCHIVED
    template.status = 'ARCHIVED';
    await template.save();
    syncAllPaintingServices().catch((e) => console.error('[Painting] service sync failed:', e.message));

    res.status(200).json({
      success: true,
      message: 'Property template archived successfully'
    });
  } catch (error) {
    console.error('Error deleting property template:', error);
    res.status(500).json({ success: false, message: 'Failed to delete template', error: error.message });
  }
};

// GET /api/admin/painting/templates/:id/analytics
exports.getTemplateUsage = async (req, res) => {
  try {
    const template = await PropertyTemplate.findById(req.params.id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    // Count consultation records matching the template code
    const consultationsCount = await PaintingConsultation.countDocuments({
      'wizardData.propertyTemplateId': template._id
    });

    // Also count by the propertyType value if it was generated before templates were registered
    const legacyCount = await PaintingConsultation.countDocuments({
      propertyType: template.code
    });

    const activeJobs = await PaintingConsultation.countDocuments({
      'wizardData.propertyTemplateId': template._id,
      status: 'QUOTE_ACCEPTED'
    });

    const lastUsedRecord = await PaintingConsultation.findOne({
      'wizardData.propertyTemplateId': template._id
    }).sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: {
        templateId: template._id,
        name: template.name,
        code: template.code,
        consultationsCount: consultationsCount + legacyCount,
        activeJobs: activeJobs,
        lastUsedDate: lastUsedRecord ? lastUsedRecord.createdAt : null
      }
    });
  } catch (error) {
    console.error('Error calculating template analytics:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch template analytics', error: error.message });
  }
};
