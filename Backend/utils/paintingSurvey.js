const Service = require('../models/Service');
const Category = require('../models/Category');
const PaintingCategory = require('../models/PaintingCategory');
const PropertyTemplate = require('../models/PropertyTemplate');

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

// Makes every property template of a painting category a normal Service in that category (so it shows
// as a normal service card and its page is designed with the standard Page Builder). Creates what is
// missing, keeps title/icon in step with the template, and switches off services whose template was
// removed / unpublished.
const syncPaintingServices = async (categoryId) => {
  const cfg = await PaintingCategory.findOne({ categoryId });
  if (!cfg) return [];
  const templates = await PropertyTemplate.find({ _id: { $in: cfg.templateIds || [] } }).select('name description thumbnailUrl status propertyType displayOrder').lean();
  const byTemplate = new Map((cfg.services || []).map((x) => [String(x.templateId), String(x.serviceId)]));
  const next = [];
  for (const t of templates) {
    const live = t.status === 'PUBLISHED';
    let svc = byTemplate.has(String(t._id)) ? await Service.findById(byTemplate.get(String(t._id))) : null;
    if (!svc) {
      svc = new Service({
        title: t.name, categoryId, serviceType: 'package_base', status: live ? 'active' : 'inactive',
        description: t.description || `${t.name} painting`, iconUrl: t.thumbnailUrl || null
      });
    } else {
      svc.title = t.name;
      svc.categoryId = categoryId;
      svc.iconUrl = t.thumbnailUrl || null;
      if (t.description) svc.description = t.description;
      svc.status = live ? 'active' : 'inactive';
      svc.packages = []; // the survey is booked with "Book Survey", not as a package
    }
    if (svc.packages && svc.packages.length) svc.packages = [];
    await svc.save();
    next.push({ templateId: t._id, serviceId: svc._id });
  }
  const keep = new Set(next.map((x) => String(x.serviceId)));
  for (const old of cfg.services || []) {
    if (!keep.has(String(old.serviceId))) await Service.updateOne({ _id: old.serviceId }, { $set: { status: 'inactive' } });
  }
  cfg.services = next;
  await cfg.save();
  return next;
};

const syncAllPaintingServices = async () => {
  const all = await PaintingCategory.find().select('categoryId').lean();
  for (const c of all) await syncPaintingServices(c.categoryId);
};

// service id -> template id for the property services of painting categories
const getPaintingPropertyMap = async () => {
  const all = await PaintingCategory.find().select('services').lean();
  const map = new Map();
  all.forEach((c) => (c.services || []).forEach((x) => map.set(String(x.serviceId), String(x.templateId))));
  return map;
};

module.exports = {
  syncPaintingServices,
  syncAllPaintingServices,
  getPaintingPropertyMap,
  isPaintingSurveyService,
  isPaintingCategory,
  isSurveyTitle,
  listPaintingCategories,
  getOrCreateSurveyService
};
