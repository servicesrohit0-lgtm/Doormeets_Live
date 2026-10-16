const Service = require('../models/Service');
const Category = require('../models/Category');
const CategoryTemplate = require('../models/CategoryTemplate');

// A category is a PAINTING category when it is built on the "Painting Service" category template — set in
// Admin → Categories (the same screens as every other service category). Nothing painting-specific to configure.
let paintingTemplateIdCache = null;
const getPaintingTemplateId = async () => {
  if (paintingTemplateIdCache) return paintingTemplateIdCache;
  const t = await CategoryTemplate.findOne({ code: 'PAINTING' }).select('_id').lean();
  if (t) paintingTemplateIdCache = String(t._id);
  return paintingTemplateIdCache;
};

const isObjectIdLike = (v) => typeof v === 'string' || (!!v && typeof v.toHexString === 'function');

// Accepts a Category doc or just its id.
const isPaintingCategory = async (categoryOrId) => {
  if (!categoryOrId) return false;
  const tplId = await getPaintingTemplateId();
  if (!tplId) return false;
  if (!isObjectIdLike(categoryOrId) && categoryOrId.templateId !== undefined) return String(categoryOrId.templateId || '') === tplId;
  const id = isObjectIdLike(categoryOrId) ? categoryOrId : categoryOrId._id;
  if (!id) return false;
  return !!(await Category.exists({ _id: id, templateId: tplId }));
};

const isSurveyTitle = (title) => /site survey/i.test(title || '');

// The Painting "site survey" is an ordinary Service named like "Painting Site Survey" under a painting category.
// Its Price Matrix rows hold the consultation fee, and it needs no sub-category.
const isPaintingSurveyService = async (serviceId, categoryId = null) => {
  if (!serviceId) return false;
  const svc = await Service.findById(serviceId).select('title categoryId').lean();
  if (!svc || !isSurveyTitle(svc.title)) return false;
  return isPaintingCategory(categoryId || svc.categoryId);
};

// Every painting category, as plain Category docs.
const listPaintingCategories = async (select = '_id title slug status zoneIds') => {
  const tplId = await getPaintingTemplateId();
  if (!tplId) return [];
  return Category.find({ templateId: tplId, status: { $ne: 'deleted' } }).select(select).lean();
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
  getPaintingTemplateId,
  isPaintingSurveyService,
  isPaintingCategory,
  isSurveyTitle,
  listPaintingCategories,
  getOrCreateSurveyService
};
