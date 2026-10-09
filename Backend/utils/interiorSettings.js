const InteriorStorefrontConfig = require('../models/InteriorStorefrontConfig');

// The image-based Category every interior catalog consultation books through (Admin -> Image based
// -> Settings). null until the admin picks one.
const getConsultationCategoryId = async () => {
  const doc = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('consultationCategoryId').lean();
  return doc?.consultationCategoryId || null;
};

module.exports = { getConsultationCategoryId };
