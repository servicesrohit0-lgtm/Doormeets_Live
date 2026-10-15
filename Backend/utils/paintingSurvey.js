const Service = require('../models/Service');
const Category = require('../models/Category');
const PaintingCategory = require('../models/PaintingCategory');

// A category is a PAINTING category only when admin set it up in Admin → Painting → Categories. Being
// called "Painting" is not enough — so removing or deleting it there really switches painting off.
const isObjectIdLike = (v) => typeof v === 'string' || (!!v && typeof v.toHexString === 'function');

// Accepts a Category doc ({_id}) or just its id.
const isPaintingCategory = async (categoryOrId) => {
  if (!categoryOrId) return false;
  const id = isObjectIdLike(categoryOrId) ? categoryOrId : categoryOrId._id;
  if (!id) return false;
  return !!(await PaintingCategory.exists({ categoryId: id }));
};

const isSurveyTitle = (title) => /site survey/i.test(title || '');

// The Painting "site survey" is an ordinary Service named like "Painting Site Survey" under a
// painting category (the Service model has no isConsultation flag, so it is recognised by that
// pair). Its Price Matrix rows hold the survey fee, and it needs no sub-category.
const isPaintingSurveyService = async (serviceId, categoryId = null) => {
  if (!serviceId) return false;
  const svc = await Service.findById(serviceId).select('title categoryId').lean();
  if (!svc || !isSurveyTitle(svc.title)) return false;
  return isPaintingCategory(categoryId || svc.categoryId);
};

// Every painting category, as plain Category docs.
const listPaintingCategories = async (select = '_id title slug status zoneIds') => {
  const ids = (await PaintingCategory.find().select('categoryId').lean()).map((c) => c.categoryId);
  return Category.find({ _id: { $in: ids } }).select(select).lean();
};

// The survey service of one painting category — created the first time it is needed.
const getOrCreateSurveyService = async (categoryId) => {
  let service = await Service.findOne({ categoryId, status: 'active', title: /site survey/i }).select('_id title categoryId').lean();
  if (!service) {
    const created = await Service.create({
      title: 'Painting Site Survey',
      categoryId,
      description: 'On-site painting inspection and laser measurement survey.',
      serviceType: 'package_base',
      status: 'active'
    });
    service = { _id: created._id, title: created.title, categoryId };
  }
  return service;
};

module.exports = {
  isPaintingSurveyService,
  isPaintingCategory,
  isSurveyTitle,
  listPaintingCategories,
  getOrCreateSurveyService
};
