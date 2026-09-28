const InteriorBanner = require('../../models/InteriorBanner');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');

const resolveZoneIds = (req, zoneIds) => {
  let finalZoneIds = Array.isArray(zoneIds) ? zoneIds.filter(Boolean) : [];
  const zoneScope = req.zoneScope;
  if (zoneScope && !zoneScope.isSuperAdmin) {
    finalZoneIds = finalZoneIds.filter(z => zoneScope.zoneIds.includes(z.toString()));
    if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
  }
  return finalZoneIds;
};

const getInteriorBanners = async (req, res) => {
  try {
    const { zoneId } = req.query;
    const conditions = [];
    const scopeFilter = await getZoneMatchFilter(req.user, 'zoneIds', { includeGlobal: true });
    if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter);
    if (zoneId) {
      conditions.push({
        $or: [{ zoneIds: zoneId }, { zoneIds: { $exists: false } }, { zoneIds: { $size: 0 } }]
      });
    }
    const query = conditions.length ? { $and: conditions } : {};
    const banners = await InteriorBanner.find(query)
      .populate('targetCategoryId', 'title slug')
      .sort({ priority: 1, createdAt: -1 });
    res.status(200).json({ success: true, data: banners });
  } catch (error) {
    console.error('Error fetching interior banners:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch interior banners' });
  }
};

const addInteriorBanner = async (req, res) => {
  try {
    const { tag, headline, subheadline, imageUrl, ctaText, targetCategoryId, consultationPrice, priority, isActive, zoneIds, features } = req.body;
    if (!imageUrl) return res.status(400).json({ success: false, message: 'Banner image is required' });
    if (!headline) return res.status(400).json({ success: false, message: 'Headline is required' });

    const banner = await InteriorBanner.create({
      tag: tag || 'PREMIUM INTERIORS',
      headline,
      subheadline: subheadline || '',
      imageUrl,
      ctaText: ctaText || 'Book a Consultation',
      targetCategoryId: targetCategoryId || null,
      consultationPrice: Number(consultationPrice) || 49,
      features: Array.isArray(features) && features.length > 0 ? features : undefined,
      priority: Number(priority) || 0,
      isActive: isActive !== false,
      zoneIds: resolveZoneIds(req, zoneIds)
    });
    res.status(201).json({ success: true, message: 'Interior banner added successfully', data: banner });
  } catch (error) {
    console.error('Error adding interior banner:', error);
    res.status(500).json({ success: false, message: 'Failed to add interior banner' });
  }
};

const updateInteriorBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const { tag, headline, subheadline, imageUrl, ctaText, targetCategoryId, consultationPrice, priority, isActive, zoneIds, features } = req.body;
    const update = {};
    if (tag !== undefined) update.tag = tag;
    if (headline !== undefined) update.headline = headline;
    if (subheadline !== undefined) update.subheadline = subheadline;
    if (imageUrl !== undefined) update.imageUrl = imageUrl;
    if (ctaText !== undefined) update.ctaText = ctaText;
    if (targetCategoryId !== undefined) update.targetCategoryId = targetCategoryId || null;
    if (consultationPrice !== undefined) update.consultationPrice = Number(consultationPrice) || 49;
    if (features !== undefined) update.features = Array.isArray(features) ? features : [];
    if (priority !== undefined) update.priority = Number(priority) || 0;
    if (isActive !== undefined) update.isActive = !!isActive;
    if (zoneIds !== undefined) update.zoneIds = resolveZoneIds(req, zoneIds);

    const banner = await InteriorBanner.findByIdAndUpdate(id, update, { new: true, runValidators: true });
    if (!banner) return res.status(404).json({ success: false, message: 'Interior banner not found' });
    res.status(200).json({ success: true, message: 'Interior banner updated successfully', data: banner });
  } catch (error) {
    console.error('Error updating interior banner:', error);
    res.status(500).json({ success: false, message: 'Failed to update interior banner' });
  }
};

const deleteInteriorBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const banner = await InteriorBanner.findByIdAndDelete(id);
    if (!banner) return res.status(404).json({ success: false, message: 'Interior banner not found' });
    res.status(200).json({ success: true, message: 'Interior banner deleted successfully' });
  } catch (error) {
    console.error('Error deleting interior banner:', error);
    res.status(500).json({ success: false, message: 'Failed to delete interior banner' });
  }
};

module.exports = {
  getInteriorBanners,
  addInteriorBanner,
  updateInteriorBanner,
  deleteInteriorBanner
};
