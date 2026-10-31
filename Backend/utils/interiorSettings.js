const InteriorStorefrontConfig = require('../models/InteriorStorefrontConfig');
const CategoryTemplate = require('../models/CategoryTemplate');
const Category = require('../models/Category');

// The image-based Category every interior catalog consultation books through.
// If not explicitly set in config, automatically falls back to the first available IMAGE_CONSULTANT category.
const getConsultationCategoryId = async () => {
  const doc = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('consultationCategoryId').lean();
  if (doc?.consultationCategoryId) return doc.consultationCategoryId;

  try {
    const tmpl = await CategoryTemplate.findOne({ code: 'IMAGE_CONSULTANT' }).select('_id').lean();
    if (tmpl) {
      const cat = await Category.findOne({ templateId: tmpl._id, isDeleted: { $ne: true } }).select('_id').lean();
      if (cat?._id) {
        await InteriorStorefrontConfig.findOneAndUpdate(
          { key: 'default' },
          { $set: { consultationCategoryId: cat._id } },
          { upsert: true }
        );
        return cat._id;
      }
    }
  } catch (err) {
    console.error('Error auto-resolving consultation category ID:', err);
  }

  return null;
};

module.exports = { getConsultationCategoryId };
