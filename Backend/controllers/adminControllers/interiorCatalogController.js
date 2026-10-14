const mongoose = require('mongoose');
const InteriorMasterProduct = require('../../models/InteriorMasterProduct');
const InteriorProduct = require('../../models/InteriorProduct');
const ConsultantProduct = require('../../models/ConsultantProduct');
const InteriorStorefrontConfig = require('../../models/InteriorStorefrontConfig');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
const { getImageBasedCategories, isImageBasedCategory } = require('./adminImageBoxController');
const { getConsultationCategoryId } = require('../../utils/interiorSettings');
const { joinLines, buildPricing } = require('../../utils/interiorPricing');
const InteriorPageDesign = require('../../models/InteriorPageDesign');
const { getDesign, clean: cleanDesign } = require('../../utils/interiorDesign');

// Admin side of the interior catalog. Three libraries linked by ticking:
//   Master Product  <- InteriorProduct.masterProductIds
//   Product         -> InteriorProduct.elements (element lines with quantity / add-on)
//   Element         =  ConsultantProduct with isInteriorElement = true
// plus Settings (the consultation category). Element prices are set on the element itself; the
// consultation fee is an ordinary service price (PricingConfig).

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const strList = (v, maxItems = 30, maxLen = 300) =>
  (Array.isArray(v) ? v : []).map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);
const urlList = (v, maxItems = 20) =>
  strList(v, maxItems, 1000).filter((u) => /^https?:\/\//i.test(u));
const idList = (v) => Array.from(new Set((Array.isArray(v) ? v : []).filter(isId).map(String)));

const PAGE_SECTION_TYPES = new Set(['recommended_products', 'image_gallery', 'includes_excludes', 'before_after', 'note', 'warranty', 'offer_image']);
const cleanPageSections = (value, allowRecommended) => (Array.isArray(value) ? value : [])
  .filter((section) => section && PAGE_SECTION_TYPES.has(section.type) && (allowRecommended || section.type !== 'recommended_products'))
  .slice(0, 20)
  .map((section, index) => ({
    id: str(section.id, 80) || `${section.type}-${index + 1}`,
    type: section.type,
    title: str(section.title, 120),
    text: str(section.text, 3000),
    images: urlList(section.images, 12),
    image: urlList([section.image], 1)[0] || '',
    beforeImage: urlList([section.beforeImage], 1)[0] || '',
    afterImage: urlList([section.afterImage], 1)[0] || '',
    included: strList(section.included, 30, 300),
    excluded: strList(section.excluded, 30, 300),
    productIds: allowRecommended ? idList(section.productIds).slice(0, 30) : []
  }));

const bad = (res, message) => res.status(400).json({ success: false, message });
const fail = (res, error, message) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message, error: error.message });
};

const slugify = (text) =>
  String(text || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'master-product';

const uniqueSlug = async (title, ignoreId = null) => {
  const base = slugify(title);
  let slug = base;
  let n = 1;
  // eslint-disable-next-line no-await-in-loop
  while (await InteriorMasterProduct.exists({ slug, ...(ignoreId ? { _id: { $ne: ignoreId } } : {}) })) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
};

// Same zone-scoping rule as ImageBox: a Zone Admin can only use their own zone(s).
const resolveZoneIds = (req, zoneIds) => {
  let finalZoneIds = Array.isArray(zoneIds) ? zoneIds.filter(isId) : [];
  const zoneScope = req.zoneScope;
  if (zoneScope && !zoneScope.isSuperAdmin) {
    finalZoneIds = finalZoneIds.filter((z) => zoneScope.zoneIds.includes(z.toString()));
    if (finalZoneIds.length === 0) finalZoneIds = zoneScope.zoneIds;
  }
  return finalZoneIds;
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// SETTINGS
// ═════════════════════════════════════════════════════════════════════════════════════════════
exports.getSettings = async (req, res) => {
  try {
    const [cats, categoryId] = await Promise.all([getImageBasedCategories(), getConsultationCategoryId()]);
    res.status(200).json({
      success: true,
      data: {
        consultationCategoryId: categoryId ? String(categoryId) : '',
        categories: cats.map((c) => ({ id: String(c._id), title: c.title, status: c.status }))
      }
    });
  } catch (error) {
    fail(res, error, 'Failed to load settings');
  }
};

exports.saveSettings = async (req, res) => {
  try {
    const { consultationCategoryId } = req.body;
    if (!isId(consultationCategoryId) || !(await isImageBasedCategory(consultationCategoryId))) {
      return bad(res, 'Select an image-based category');
    }
    await InteriorStorefrontConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: { consultationCategoryId, updatedBy: req.user?._id || null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    // Elements carry the consultation category so the vendor's "recommend products" list (which
    // reads the booked category) finds them.
    await ConsultantProduct.updateMany({ isInteriorElement: true }, { $set: { categoryId: consultationCategoryId } });
    res.status(200).json({ success: true, message: 'Settings saved' });
  } catch (error) {
    fail(res, error, 'Failed to save settings');
  }
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// PAGE DESIGN — one design for every Product page / Element page
// ═════════════════════════════════════════════════════════════════════════════════════════════
exports.getPageDesign = async (req, res) => {
  try {
    res.status(200).json({ success: true, data: await getDesign() });
  } catch (error) {
    fail(res, error, 'Failed to load the page design');
  }
};

exports.savePageDesign = async (req, res) => {
  try {
    await InteriorPageDesign.findOneAndUpdate(
      { key: 'default' },
      { $set: { product: cleanDesign('product', req.body?.product), element: cleanDesign('element', req.body?.element), updatedBy: req.user?._id || null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    res.status(200).json({ success: true, message: 'Design saved', data: await getDesign() });
  } catch (error) {
    fail(res, error, 'Failed to save the page design');
  }
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// MASTER PRODUCTS
// ═════════════════════════════════════════════════════════════════════════════════════════════
exports.getMasterProducts = async (req, res) => {
  try {
    const conditions = [{ isDeleted: false }];
    const scopeFilter = await getZoneMatchFilter(req.user, 'zoneIds', { includeGlobal: true });
    if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter);

    const masters = await InteriorMasterProduct.find({ $and: conditions }).sort({ displayOrder: 1, createdAt: -1 }).lean();
    const counts = await InteriorProduct.aggregate([
      { $match: { isDeleted: false, masterProductIds: { $in: masters.map((m) => m._id) } } },
      { $unwind: '$masterProductIds' },
      { $group: { _id: '$masterProductIds', count: { $sum: 1 } } }
    ]);
    const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
    res.status(200).json({
      success: true,
      data: masters.map((m) => ({ ...m, productCount: countMap.get(String(m._id)) || 0 }))
    });
  } catch (error) {
    fail(res, error, 'Failed to fetch master products');
  }
};

const masterFields = (req, body) => {
  const out = {};
  if (body.title !== undefined) out.title = str(body.title, 150);
  if (body.description !== undefined) out.description = str(body.description, 500);
  if (body.imageUrl !== undefined) out.imageUrl = str(body.imageUrl, 1000);
  if (body.displayOrder !== undefined) out.displayOrder = Number(body.displayOrder) || 0;
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  // Only touch zoneIds when sent, so a plain active toggle never wipes the zone setup.
  if (body.zoneIds !== undefined) out.zoneIds = resolveZoneIds(req, body.zoneIds);
  return out;
};

exports.createMasterProduct = async (req, res) => {
  try {
    const data = masterFields(req, req.body);
    if (!data.title) return bad(res, 'Title is required');
    if (data.zoneIds === undefined) data.zoneIds = resolveZoneIds(req, []);
    const master = await InteriorMasterProduct.create({ ...data, slug: await uniqueSlug(data.title) });
    res.status(201).json({ success: true, message: 'Master product created', data: master });
  } catch (error) {
    fail(res, error, 'Failed to create master product');
  }
};

exports.updateMasterProduct = async (req, res) => {
  try {
    const master = await InteriorMasterProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!master) return res.status(404).json({ success: false, message: 'Master product not found' });
    const data = masterFields(req, req.body);
    if (data.title !== undefined && !data.title) return bad(res, 'Title is required');
    Object.assign(master, data);
    await master.save();
    res.status(200).json({ success: true, message: 'Master product updated', data: master });
  } catch (error) {
    fail(res, error, 'Failed to update master product');
  }
};

// The ticked list of products shown under this master product (replaces the previous list).
exports.setMasterProductProducts = async (req, res) => {
  try {
    const master = await InteriorMasterProduct.findOne({ _id: req.params.id, isDeleted: false }).select('_id').lean();
    if (!master) return res.status(404).json({ success: false, message: 'Master product not found' });
    const productIds = idList(req.body.productIds).map(oid);
    await InteriorProduct.updateMany({ masterProductIds: master._id, _id: { $nin: productIds } }, { $pull: { masterProductIds: master._id } });
    await InteriorProduct.updateMany({ _id: { $in: productIds }, isDeleted: false }, { $addToSet: { masterProductIds: master._id } });
    res.status(200).json({ success: true, message: 'Products updated' });
  } catch (error) {
    fail(res, error, 'Failed to update products');
  }
};

exports.deleteMasterProduct = async (req, res) => {
  try {
    const master = await InteriorMasterProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!master) return res.status(404).json({ success: false, message: 'Master product not found' });
    // Products stay in the library; they are only un-ticked from this master product.
    await InteriorProduct.updateMany({ masterProductIds: master._id }, { $pull: { masterProductIds: master._id } });
    master.isDeleted = true;
    master.isActive = false;
    await master.save();
    res.status(200).json({ success: true, message: 'Master product deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete master product');
  }
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// PRODUCTS
// ═════════════════════════════════════════════════════════════════════════════════════════════
exports.getProductFilters = async (req, res) => {
  try {
    const config = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('productFilters').lean();
    res.status(200).json({ success: true, data: config?.productFilters || [] });
  } catch (error) {
    fail(res, error, 'Failed to fetch product filters');
  }
};

exports.createProductFilter = async (req, res) => {
  try {
    const name = str(req.body?.name, 60);
    if (!name) return bad(res, 'Filter name is required');
    const config = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('productFilters').lean();
    const filters = config?.productFilters || [];
    if (filters.some((filter) => filter.name.toLowerCase() === name.toLowerCase())) {
      return bad(res, 'A filter with this name already exists');
    }
    if (filters.length >= 30) return bad(res, 'You can create up to 30 filters');
    const filter = { id: new mongoose.Types.ObjectId().toString(), name };
    await InteriorStorefrontConfig.findOneAndUpdate(
      { key: 'default' },
      { $push: { productFilters: filter }, $set: { updatedBy: req.user?._id || null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    res.status(201).json({ success: true, message: 'Filter created', data: filter });
  } catch (error) {
    fail(res, error, 'Failed to create product filter');
  }
};

exports.deleteProductFilter = async (req, res) => {
  try {
    const id = str(req.params.id, 80);
    const config = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('productFilters').lean();
    if (!(config?.productFilters || []).some((filter) => filter.id === id)) {
      return res.status(404).json({ success: false, message: 'Filter not found' });
    }
    await Promise.all([
      InteriorStorefrontConfig.updateOne({ key: 'default' }, { $pull: { productFilters: { id } }, $set: { updatedBy: req.user?._id || null } }),
      InteriorProduct.updateMany({ filterIds: id }, { $pull: { filterIds: id } })
    ]);
    res.status(200).json({ success: true, message: 'Filter deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete product filter');
  }
};

exports.setProductFilterProducts = async (req, res) => {
  try {
    const id = str(req.params.id, 80);
    const config = await InteriorStorefrontConfig.findOne({ key: 'default' }).select('productFilters').lean();
    if (!(config?.productFilters || []).some((filter) => filter.id === id)) {
      return res.status(404).json({ success: false, message: 'Filter not found' });
    }
    const productIds = idList(req.body?.productIds).map(oid);
    const known = await InteriorProduct.countDocuments({ _id: { $in: productIds }, isDeleted: false });
    if (known !== productIds.length) return bad(res, 'A selected product does not exist');
    await InteriorProduct.updateMany({ filterIds: id }, { $pull: { filterIds: id } });
    if (productIds.length) {
      await InteriorProduct.updateMany({ _id: { $in: productIds }, isDeleted: false }, { $addToSet: { filterIds: id } });
    }
    res.status(200).json({ success: true, message: 'Filter products updated' });
  } catch (error) {
    fail(res, error, 'Failed to update filter products');
  }
};

const elementMapFor = async (products) => {
  const ids = new Set();
  products.forEach((p) => (p.elements || []).forEach((l) => ids.add(String(l.elementId))));
  const rows = await ConsultantProduct.find({ _id: { $in: Array.from(ids) }, isDeleted: false, isActive: true })
    .select('name price priceUnit images').lean();
  return new Map(rows.map((e) => [String(e._id), e]));
};

exports.getProducts = async (req, res) => {
  try {
    const match = { isDeleted: false };
    if (req.query.masterProductId) {
      if (!isId(req.query.masterProductId)) return bad(res, 'Invalid master product');
      match.masterProductIds = oid(req.query.masterProductId);
    }
    if (req.query.search) match.title = { $regex: String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const products = await InteriorProduct.find(match).sort({ displayOrder: 1, createdAt: -1 }).lean();
    const elements = await elementMapFor(products);
    res.status(200).json({
      success: true,
      data: products.map((p) => {
        const { startsAt, estimatedTotal } = buildPricing(joinLines(p.elements, elements));
        return { ...p, elementCount: (p.elements || []).length, startsAt, estimatedTotal };
      })
    });
  } catch (error) {
    fail(res, error, 'Failed to fetch products');
  }
};

exports.getProduct = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ success: false, message: 'Product not found' });
    const product = await InteriorProduct.findOne({ _id: req.params.id, isDeleted: false }).lean();
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    // Every element of the lines, including inactive ones, so the admin sees what is linked.
    const rows = await ConsultantProduct.find({ _id: { $in: (product.elements || []).map((l) => l.elementId) }, isDeleted: false }).lean();
    res.status(200).json({ success: true, data: { ...product, elementDocs: rows } });
  } catch (error) {
    fail(res, error, 'Failed to fetch product');
  }
};

const productFields = (body) => {
  const out = {};
  if (body.title !== undefined) out.title = str(body.title, 150);
  if (body.masterProductIds !== undefined) out.masterProductIds = idList(body.masterProductIds).map(oid);
  if (body.conceptBadge !== undefined) out.conceptBadge = str(body.conceptBadge, 80);
  if (body.description !== undefined) out.description = str(body.description, 1000);
  if (body.dimensionNote !== undefined) out.dimensionNote = str(body.dimensionNote, 150);
  if (body.extraCostNote !== undefined) out.extraCostNote = str(body.extraCostNote, 200);
  if (body.images !== undefined) out.images = urlList(body.images, 10);
  if (body.estimatedTotalNote !== undefined) out.estimatedTotalNote = str(body.estimatedTotalNote, 200);
  if (body.showMaterialSampleBanner !== undefined) out.showMaterialSampleBanner = !!body.showMaterialSampleBanner;
  if (body.materialSampleText !== undefined) out.materialSampleText = str(body.materialSampleText, 200);
  if (body.consultationNote !== undefined) out.consultationNote = str(body.consultationNote, 150);
  if (body.faqs !== undefined) {
    out.faqs = (Array.isArray(body.faqs) ? body.faqs : [])
      .map((f) => ({ q: str(f?.q, 300), a: str(f?.a, 2000) }))
      .filter((f) => f.q && f.a)
      .slice(0, 20);
  }
  if (body.pageSections !== undefined) out.pageSections = cleanPageSections(body.pageSections, true);
  if (body.showInInspired !== undefined) out.showInInspired = !!body.showInInspired;
  if (body.inspiredOrder !== undefined) out.inspiredOrder = Number(body.inspiredOrder) || 0;
  if (body.displayOrder !== undefined) out.displayOrder = Number(body.displayOrder) || 0;
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  return out;
};

const checkMasters = async (ids) => {
  if (!ids || ids.length === 0) return true;
  const count = await InteriorMasterProduct.countDocuments({ _id: { $in: ids }, isDeleted: false });
  return count === ids.length;
};

exports.createProduct = async (req, res) => {
  try {
    const data = productFields(req.body);
    if (!data.title) return bad(res, 'Product name is required');
    if (!(await checkMasters(data.masterProductIds))) return bad(res, 'A selected master product does not exist');
    const product = await InteriorProduct.create(data);
    res.status(201).json({ success: true, message: 'Product created', data: product });
  } catch (error) {
    fail(res, error, 'Failed to create product');
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const product = await InteriorProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    const data = productFields(req.body);
    if (data.title !== undefined && !data.title) return bad(res, 'Product name is required');
    if (!(await checkMasters(data.masterProductIds))) return bad(res, 'A selected master product does not exist');
    Object.assign(product, data);
    await product.save();
    res.status(200).json({ success: true, message: 'Product updated', data: product });
  } catch (error) {
    fail(res, error, 'Failed to update product');
  }
};

// The element lines of a product, in order (replaces the previous list).
exports.setProductElements = async (req, res) => {
  try {
    const product = await InteriorProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    const seen = new Set();
    const lines = (Array.isArray(req.body.lines) ? req.body.lines : [])
      .filter((l) => l && isId(l.elementId) && !seen.has(String(l.elementId)) && seen.add(String(l.elementId)))
      .slice(0, 60)
      .map((l) => ({
        elementId: oid(l.elementId),
        quantity: Math.max(1, Math.floor(num(l.quantity, 1)) || 1),
        isOptional: !!l.isOptional,
        lineTitle: str(l.lineTitle, 150),
        shortNote: str(l.shortNote, 200),
        lineIcon: str(l.lineIcon, 30) || 'base'
      }));
    const known = await ConsultantProduct.countDocuments({ _id: { $in: lines.map((l) => l.elementId) }, isInteriorElement: true, isDeleted: false });
    if (known !== lines.length) return bad(res, 'A selected element does not exist');
    product.elements = lines;
    await product.save();
    res.status(200).json({ success: true, message: 'Elements updated', data: product });
  } catch (error) {
    fail(res, error, 'Failed to update elements');
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const product = await InteriorProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    // Elements stay in the library; only this product is removed.
    product.isDeleted = true;
    product.isActive = false;
    product.masterProductIds = [];
    await product.save();
    res.status(200).json({ success: true, message: 'Product deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete product');
  }
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// ELEMENTS
// ═════════════════════════════════════════════════════════════════════════════════════════════
exports.getElements = async (req, res) => {
  try {
    const match = { isDeleted: false, isInteriorElement: true };
    if (req.query.search) match.name = { $regex: String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const elements = await ConsultantProduct.find(match).sort({ displayOrder: 1, createdAt: -1 }).lean();
    const usage = await InteriorProduct.aggregate([
      { $match: { isDeleted: false } },
      { $unwind: '$elements' },
      { $group: { _id: '$elements.elementId', count: { $sum: 1 } } }
    ]);
    const usageMap = new Map(usage.map((u) => [String(u._id), u.count]));
    res.status(200).json({
      success: true,
      data: elements.map((e) => ({ ...e, usedIn: usageMap.get(String(e._id)) || 0 }))
    });
  } catch (error) {
    fail(res, error, 'Failed to fetch elements');
  }
};

const elementFields = (body) => {
  const out = {};
  if (body.name !== undefined) out.name = str(body.name, 150);
  if (body.description !== undefined) out.description = str(body.description, 2000);
  if (body.subtitle !== undefined) out.subtitle = str(body.subtitle, 300);
  if (body.price !== undefined) out.price = num(body.price);
  if (body.mrp !== undefined) out.mrp = num(body.mrp);
  if (body.priceUnit !== undefined) out.priceUnit = str(body.priceUnit, 30) || 'piece';
  if (body.elementCode !== undefined) out.elementCode = str(body.elementCode, 60);
  if (body.breadcrumb !== undefined) out.breadcrumb = str(body.breadcrumb, 200);
  if (body.badge !== undefined) out.badge = str(body.badge, 80);
  if (body.deliveryNote !== undefined) out.deliveryNote = str(body.deliveryNote, 200);
  if (body.disclaimer !== undefined) out.disclaimer = str(body.disclaimer, 400);
  if (body.includedItems !== undefined) out.includedItems = strList(body.includedItems, 30, 200);
  if (body.images !== undefined) {
    out.images = (Array.isArray(body.images) ? body.images : [])
      .map((i) => ({ url: str(i?.url, 1000), publicId: str(i?.publicId, 300) || 'external' }))
      .filter((i) => /^https?:\/\//i.test(i.url))
      .slice(0, 12);
  }
  if (body.specifications !== undefined) {
    out.specifications = (Array.isArray(body.specifications) ? body.specifications : [])
      .map((s) => ({ icon: str(s?.icon, 30) || 'box', iconUrl: str(s?.iconUrl, 1000), label: str(s?.label, 60), value: str(s?.value, 120) }))
      .filter((s) => s.label || s.value)
      .slice(0, 12);
  }
  if (body.accordions !== undefined) {
    out.accordions = (Array.isArray(body.accordions) ? body.accordions : [])
      .map((a) => ({ title: str(a?.title, 100), content: str(a?.content, 3000) }))
      .filter((a) => a.title || a.content)
      .slice(0, 10);
  }
  if (body.pageSections !== undefined) out.pageSections = cleanPageSections(body.pageSections, false);
  if (body.displayOrder !== undefined) out.displayOrder = Number(body.displayOrder) || 0;
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  return out;
};

const findElement = (id) => ConsultantProduct.findOne({ _id: id, isDeleted: false, isInteriorElement: true });

exports.createElement = async (req, res) => {
  try {
    const categoryId = await getConsultationCategoryId();
    if (!categoryId) return bad(res, 'First pick the consultation category in Settings');
    const data = elementFields(req.body);
    if (!data.name) return bad(res, 'Element name is required');
    if (data.mrp > 0 && data.mrp < (data.price || 0)) return bad(res, 'M.R.P. cannot be lower than the price');
    const element = await ConsultantProduct.create({
      ...data,
      isInteriorElement: true,
      categoryId,
      createdBy: req.user?._id || null,
      updatedBy: req.user?._id || null
    });
    res.status(201).json({ success: true, message: 'Element created', data: element });
  } catch (error) {
    fail(res, error, 'Failed to create element');
  }
};

exports.updateElement = async (req, res) => {
  try {
    const element = await findElement(req.params.id);
    if (!element) return res.status(404).json({ success: false, message: 'Element not found' });
    const data = elementFields(req.body);
    if (data.name !== undefined && !data.name) return bad(res, 'Element name is required');
    const price = data.price !== undefined ? data.price : element.price;
    const mrp = data.mrp !== undefined ? data.mrp : element.mrp;
    if (mrp > 0 && mrp < price) return bad(res, 'M.R.P. cannot be lower than the price');
    Object.assign(element, data, { updatedBy: req.user?._id || null });
    await element.save();
    res.status(200).json({ success: true, message: 'Element updated', data: element });
  } catch (error) {
    fail(res, error, 'Failed to update element');
  }
};

exports.deleteElement = async (req, res) => {
  try {
    const element = await findElement(req.params.id);
    if (!element) return res.status(404).json({ success: false, message: 'Element not found' });
    const usedIn = await InteriorProduct.countDocuments({ isDeleted: false, 'elements.elementId': element._id });
    if (usedIn > 0) return bad(res, `This element is used in ${usedIn} product${usedIn === 1 ? '' : 's'}. Remove it from them first.`);
    // Past bookings keep their own name/price/image snapshot, so a soft delete is always safe.
    element.isDeleted = true;
    element.isActive = false;
    element.updatedBy = req.user?._id || null;
    await element.save();
    res.status(200).json({ success: true, message: 'Element deleted' });
  } catch (error) {
    fail(res, error, 'Failed to delete element');
  }
};
