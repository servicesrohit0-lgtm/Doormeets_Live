const mongoose = require('mongoose');
const InteriorMasterProduct = require('../../models/InteriorMasterProduct');
const InteriorProduct = require('../../models/InteriorProduct');
const ConsultantProduct = require('../../models/ConsultantProduct');
const ConsultantPage = require('../../models/ConsultantPage');
const Service = require('../../models/Service');
const { applyZone, joinLines, buildPricing } = require('../../utils/interiorPricing');
const { resolveConsultationFee } = require('../../utils/consultantFee');
const { getConsultationCategoryId } = require('../../utils/interiorSettings');
const { getDesign } = require('../../utils/interiorDesign');

// Customer side of the interior catalog: Master Product -> Product -> Element.
//   GET /public/interior/master-products            tiles ("Service Categories" / "Explore by Room")
//   GET /public/interior/master-products/:slug      one master product + its products
//   GET /public/interior/products/:id               a product: element lines, price details, consultation
//   GET /public/interior/elements/:id?product=      one element's full page

const isId = (v) => mongoose.Types.ObjectId.isValid(v);

// Customer's zone: explicit zoneId, else resolved from coordinates (same as the consultant page).
const resolveZoneId = async (req) => {
  if (isId(req.query.zoneId)) return String(req.query.zoneId);
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (req.query.lat && req.query.lng && Number.isFinite(lat) && Number.isFinite(lng)) {
    try {
      const zone = await require('../../services/zoneService').findZoneByLocation(lat, lng);
      return zone?._id ? String(zone._id) : null;
    } catch (err) {
      console.error('Interior catalog: zone resolution failed, using default prices:', err);
    }
  }
  return null;
};

const zoneVisibleFilter = (zoneId) => ({
  $or: [
    ...(zoneId ? [{ zoneIds: new mongoose.Types.ObjectId(zoneId) }] : []),
    { zoneIds: { $exists: false } },
    { zoneIds: { $size: 0 } }
  ]
});

const visibleMasters = (zoneId, extra = {}) =>
  InteriorMasterProduct.find({ isActive: true, isDeleted: false, ...zoneVisibleFilter(zoneId), ...extra })
    .sort({ displayOrder: 1, createdAt: 1 })
    .lean();

// Active, zone-adjusted elements used by the given products, keyed by id.
const elementsFor = async (products, zoneId) => {
  const ids = new Set();
  products.forEach((p) => (p.elements || []).forEach((l) => ids.add(String(l.elementId))));
  const rows = await ConsultantProduct.find({ _id: { $in: Array.from(ids) }, isInteriorElement: true, isActive: true, isDeleted: false }).lean();
  const map = new Map();
  rows.forEach((row) => {
    const el = applyZone(row, zoneId);
    if (el) map.set(String(el._id), el);
  });
  return map;
};

const consultationFor = async (fallbackCategoryId, zoneId, note = '') => {
  const categoryId = (await getConsultationCategoryId()) || fallbackCategoryId || null;
  if (!categoryId) return { available: false, fee: 0, serviceId: null, categoryId: null, note };
  const [service, page] = await Promise.all([
    Service.findOne({ categoryId, serviceType: 'image_base', status: 'active' }).select('_id').lean(),
    ConsultantPage.findOne({ categoryId }).select('consultationFee').lean()
  ]);
  return {
    ...(await resolveConsultationFee(service?._id, zoneId, page?.consultationFee)),
    serviceId: service?._id || null,
    categoryId: String(categoryId),
    note
  };
};

const masterCard = (m, extra = {}) => ({
  id: String(m._id),
  title: m.title,
  slug: m.slug,
  description: m.description || '',
  image: m.imageUrl || '',
  ...extra
});

const productCard = (p, elementsById) => {
  const joined = joinLines(p.elements, elementsById);
  return {
    id: String(p._id),
    title: p.title,
    description: p.description || '',
    conceptBadge: p.conceptBadge || '',
    dimensionNote: p.dimensionNote || '',
    image: p.images?.[0] || joined.find((e) => e.images?.[0]?.url)?.images[0].url || '',
    startsAt: buildPricing(joined).startsAt,
    elementCount: joined.length
  };
};

exports.listMasterProducts = async (req, res) => {
  try {
    const zoneId = await resolveZoneId(req);
    const masters = await visibleMasters(zoneId);
    const products = await InteriorProduct.find({
      masterProductIds: { $in: masters.map((m) => m._id) },
      isActive: true,
      isDeleted: false,
      'elements.0': { $exists: true }
    }).select('masterProductIds').lean();
    const counts = new Map();
    products.forEach((p) => p.masterProductIds.forEach((id) => counts.set(String(id), (counts.get(String(id)) || 0) + 1)));
    res.status(200).json({
      success: true,
      data: masters
        .map((m) => masterCard(m, { productCount: counts.get(String(m._id)) || 0 }))
        .filter((m) => m.productCount > 0)
    });
  } catch (error) {
    console.error('Error listing interior master products:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch master products' });
  }
};

exports.getMasterProduct = async (req, res) => {
  try {
    const zoneId = await resolveZoneId(req);
    const [master] = await visibleMasters(zoneId, { slug: req.params.slug });
    if (!master) return res.status(404).json({ success: false, message: 'Not found' });

    const products = await InteriorProduct.find({ masterProductIds: master._id, isActive: true, isDeleted: false })
      .sort({ displayOrder: 1, createdAt: 1 }).lean();
    const elementsById = await elementsFor(products, zoneId);
    const cards = products.map((p) => productCard(p, elementsById)).filter((p) => p.elementCount > 0);

    res.status(200).json({ success: true, data: { master: masterCard(master), products: cards } });
  } catch (error) {
    console.error('Error fetching interior master product:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch master product' });
  }
};

exports.getProduct = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ success: false, message: 'Not found' });
    const zoneId = await resolveZoneId(req);
    const product = await InteriorProduct.findOne({ _id: req.params.id, isActive: true, isDeleted: false }).lean();
    if (!product) return res.status(404).json({ success: false, message: 'Not found' });
    // The product must sit under at least one master product the customer can see.
    const masters = await visibleMasters(zoneId, { _id: { $in: product.masterProductIds || [] } });
    if (masters.length === 0) return res.status(404).json({ success: false, message: 'Not found' });
    const master = masters.find((m) => m.slug === req.query.master) || masters[0];

    const joined = joinLines(product.elements, await elementsFor([product], zoneId));
    const { priceDetails, startsAt, estimatedTotal } = buildPricing(joined);
    const recommendedIds = (product.pageSections || [])
      .filter((section) => section?.type === 'recommended_products')
      .flatMap((section) => Array.isArray(section.productIds) ? section.productIds : [])
      .filter(isId);
    const recommendedRows = recommendedIds.length
      ? await InteriorProduct.find({ _id: { $in: recommendedIds }, isActive: true, isDeleted: false }).lean()
      : [];
    const recommendedById = new Map(recommendedRows.map((row) => [String(row._id), row]));
    const recommendedElements = await elementsFor(recommendedRows, zoneId);
    const recommendedProducts = recommendedIds
      .map((recommendedId) => recommendedById.get(String(recommendedId)))
      .filter(Boolean)
      .map((row) => productCard(row, recommendedElements));

    res.status(200).json({
      success: true,
      data: {
        product: {
          id: String(product._id),
          title: product.title,
          conceptBadge: product.conceptBadge || '',
          description: product.description || '',
          dimensionNote: product.dimensionNote || '',
          extraCostNote: product.extraCostNote || '',
          images: product.images || [],
          estimatedTotalNote: product.estimatedTotalNote || '',
          showMaterialSampleBanner: !!product.showMaterialSampleBanner,
          materialSampleText: product.materialSampleText || '',
          faqs: product.faqs || [],
          pageSections: product.pageSections || [],
          startsAt,
          estimatedTotal
        },
        master: masterCard(master),
        priceDetails,
        elements: joined,
        recommendedProducts,
        design: (await getDesign()).product,
        consultation: await consultationFor(master.categoryId, zoneId, product.consultationNote || '')
      }
    });
  } catch (error) {
    console.error('Error fetching interior product:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch product' });
  }
};

exports.getElement = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ success: false, message: 'Not found' });
    const zoneId = await resolveZoneId(req);
    const row = await ConsultantProduct.findOne({ _id: req.params.id, isInteriorElement: true, isActive: true, isDeleted: false }).lean();
    const element = row && applyZone(row, zoneId);
    if (!element) return res.status(404).json({ success: false, message: 'Not found' });

    // The product the customer came from (?product=), else any active product that uses it.
    const productQuery = { 'elements.elementId': element._id, isActive: true, isDeleted: false };
    const product = (isId(req.query.product) && await InteriorProduct.findOne({ ...productQuery, _id: req.query.product }).lean())
      || await InteriorProduct.findOne(productQuery).sort({ displayOrder: 1 }).lean();
    if (!product) return res.status(404).json({ success: false, message: 'Not found' });
    const [master] = await visibleMasters(zoneId, { _id: { $in: product.masterProductIds || [] } });
    if (!master) return res.status(404).json({ success: false, message: 'Not found' });

    res.status(200).json({
      success: true,
      data: {
        element,
        product: { id: String(product._id), title: product.title },
        master: masterCard(master),
        design: (await getDesign()).element,
        consultation: await consultationFor(master.categoryId, zoneId, product.consultationNote || '')
      }
    });
  } catch (error) {
    console.error('Error fetching interior element:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch element' });
  }
};
