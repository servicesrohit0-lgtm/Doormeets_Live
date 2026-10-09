const ImageBox = require('../../models/ImageBox');
const Category = require('../../models/Category');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');

// Same zone-scoping rule as adminBannerController: a Zone Admin can only assign their own
// zone(s) and can never leave a box global; Super Admin can set any zoneIds ([] = every zone).
const resolveZoneIds = (req, zoneIds) => {
  let finalZoneIds = Array.isArray(zoneIds) ? zoneIds.filter(Boolean) : [];
  const zoneScope = req.zoneScope;
  if (zoneScope && !zoneScope.isSuperAdmin) {
    finalZoneIds = finalZoneIds.filter(z => zoneScope.zoneIds.includes(z.toString()));
    if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
  }
  return finalZoneIds;
};

// Only image-based (IMAGE_CONSULTANT) categories can be assigned to an image box: categories on
// that template, plus any category that holds an image_base service.
const getImageBasedCategories = async () => {
  const CategoryTemplate = require('../../models/CategoryTemplate');
  const Service = require('../../models/Service');
  const template = await CategoryTemplate.findOne({ code: 'IMAGE_CONSULTANT' }).select('_id').lean();
  const serviceCategoryIds = await Service.distinct('categoryId', { serviceType: 'image_base' });
  const or = [];
  if (template) or.push({ templateId: template._id });
  if (serviceCategoryIds.length) or.push({ _id: { $in: serviceCategoryIds } });
  if (!or.length) return [];
  return Category.find({ $or: or, isGroupCategory: { $ne: true }, status: { $ne: 'inactive' } })
    .select('title slug status')
    .sort({ title: 1 })
    .lean();
};

const listImageBasedCategories = async (req, res) => {
  try {
    const cats = await getImageBasedCategories();
    res.status(200).json({ success: true, data: cats.map(c => ({ id: String(c._id), title: c.title, status: c.status })) });
  } catch (error) {
    console.error('Error fetching image-based categories:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch image-based categories' });
  }
};

const isImageBasedCategory = async (categoryId) => {
  const cats = await getImageBasedCategories();
  return cats.some(c => String(c._id) === String(categoryId));
};

const getImageBoxes = async (req, res) => {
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
    const boxes = await ImageBox.find(query)
      .populate('categoryId', 'title slug status')
      .sort({ priority: 1, createdAt: -1 });
    res.status(200).json({ success: true, data: boxes });
  } catch (error) {
    console.error('Error fetching image boxes:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch image boxes' });
  }
};

const addImageBox = async (req, res) => {
  try {
    const { title, imageUrl, categoryId, priority, isActive, zoneIds } = req.body;
    if (!imageUrl) return res.status(400).json({ success: false, message: 'Image is required' });
    if (!categoryId) return res.status(400).json({ success: false, message: 'Please assign a category' });
    if (!(await isImageBasedCategory(categoryId))) {
      return res.status(400).json({ success: false, message: 'Only image-based categories can be assigned to an image box' });
    }

    const box = await ImageBox.create({
      title: title || '',
      imageUrl,
      categoryId,
      priority: Number(priority) || 0,
      isActive: isActive !== false,
      zoneIds: resolveZoneIds(req, zoneIds)
    });
    res.status(201).json({ success: true, message: 'Image box added successfully', data: box });
  } catch (error) {
    console.error('Error adding image box:', error);
    res.status(500).json({ success: false, message: 'Failed to add image box' });
  }
};

const updateImageBox = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, imageUrl, categoryId, priority, isActive, zoneIds } = req.body;
    const update = {};
    if (title !== undefined) update.title = title;
    if (imageUrl) update.imageUrl = imageUrl;
    if (categoryId) {
      if (!(await isImageBasedCategory(categoryId))) {
        return res.status(400).json({ success: false, message: 'Only image-based categories can be assigned to an image box' });
      }
      update.categoryId = categoryId;
    }
    if (priority !== undefined) update.priority = Number(priority) || 0;
    if (isActive !== undefined) update.isActive = Boolean(isActive);
    // Only touch zoneIds when sent, so a plain active/order toggle never wipes the zone setup.
    if (zoneIds !== undefined) update.zoneIds = resolveZoneIds(req, zoneIds);

    const box = await ImageBox.findByIdAndUpdate(id, update, { new: true });
    if (!box) return res.status(404).json({ success: false, message: 'Image box not found' });
    res.status(200).json({ success: true, message: 'Image box updated successfully', data: box });
  } catch (error) {
    console.error('Error updating image box:', error);
    res.status(500).json({ success: false, message: 'Failed to update image box' });
  }
};

const deleteImageBox = async (req, res) => {
  try {
    const box = await ImageBox.findByIdAndDelete(req.params.id);
    if (!box) return res.status(404).json({ success: false, message: 'Image box not found' });
    res.status(200).json({ success: true, message: 'Image box deleted successfully' });
  } catch (error) {
    console.error('Error deleting image box:', error);
    res.status(500).json({ success: false, message: 'Failed to delete image box' });
  }
};

module.exports = { getImageBasedCategories, isImageBasedCategory, getImageBoxes, listImageBasedCategories, addImageBox, updateImageBox, deleteImageBox };
