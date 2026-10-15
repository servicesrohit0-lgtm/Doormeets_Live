const mongoose = require('mongoose');
const Category = require('../../models/Category');
const PaintingCategory = require('../../models/PaintingCategory');
const PropertyTemplate = require('../../models/PropertyTemplate');
const PaintBrand = require('../../models/PaintBrand');
const Service = require('../../models/Service');
require('../../models/Zone'); // registered for the zone-name populate below
const {
  isPaintingCategory,
  listPaintingCategories,
  getOrCreateSurveyService,
  syncPaintingServices
} = require('../../utils/paintingSurvey');

const validId = (v) => (mongoose.Types.ObjectId.isValid(v) ? String(v) : null);

/**
 * GET /api/public/painting/survey-target?zoneId=&categoryId=
 *
 * The painting "Book Survey" flow adds a site-survey line to the cart. That line needs a real
 * Service (and its Category). The category is the painting category the customer came through
 * (`categoryId`), or — when none is given — a painting category that serves their zone. Its survey
 * service is created the first time it is needed, and the response carries the survey fee admin
 * set for the customer's zone (Admin → Painting → Consultation Fee), so what the page shows is
 * what createBooking charges.
 */
exports.getPaintingSurveyTarget = async (req, res) => {
  try {
    const zoneId = validId(req.query.zoneId);
    const wantedCategoryId = validId(req.query.categoryId);

    let candidates = await listPaintingCategories('_id title slug zoneIds status');
    candidates = candidates.filter((c) => c.status === 'active');
    if (wantedCategoryId) candidates = candidates.filter((c) => String(c._id) === wantedCategoryId);

    if (candidates.length === 0) {
      return res.status(404).json({ success: false, message: 'Painting is not available yet. Please check back soon.' });
    }

    const servesZone = (c) => zoneId && (c.zoneIds || []).some((z) => String(z) === zoneId);
    const isGlobal = (c) => !c.zoneIds || c.zoneIds.length === 0;
    const category = candidates.find(servesZone) || candidates.find(isGlobal);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Painting is not available in your area yet.' });
    }

    const service = await getOrCreateSurveyService(category._id);
    const { resolveConsultationFee } = require('../../utils/consultantFee');
    const { available, fee } = await resolveConsultationFee(service._id, zoneId, 0);

    return res.status(200).json({
      success: true,
      data: { serviceId: service._id, categoryId: category._id, categoryTitle: category.title, consultationFee: fee, available }
    });
  } catch (error) {
    console.error('[PaintingSurvey] getPaintingSurveyTarget error:', error);
    return res.status(500).json({ success: false, message: 'Could not prepare the painting survey. Please try again.' });
  }
};

/**
 * GET /api/public/painting/templates?categoryId=
 *
 * The property packages the customer sees on the painting page: the templates admin assigned to
 * this painting category (Admin → Painting → Categories) that are published. Each carries its
 * rooms summarised, and the starting ₹/sq ft from the cheapest active brand tier.
 */
exports.getPaintingTemplatesPublic = async (req, res) => {
  try {
    const categoryId = validId(req.query.categoryId);

    // The templates assigned to this painting category; with no category given, those of every painting
    // category. A category that is not set up for painting offers nothing.
    const filter = { status: 'PUBLISHED' };
    if (categoryId) {
      const cfg = await PaintingCategory.findOne({ categoryId }).select('templateIds').lean();
      filter._id = { $in: cfg ? (cfg.templateIds || []) : [] };
    } else {
      const all = await PaintingCategory.find().select('templateIds').lean();
      filter._id = { $in: all.flatMap((c) => c.templateIds || []) };
    }

    const [templates, brands] = await Promise.all([
      PropertyTemplate.find(filter).sort({ displayOrder: 1, createdAt: 1 }).lean(),
      PaintBrand.find({ isDeleted: false, status: true }).select('name tiers').lean()
    ]);

    const rates = brands.flatMap((b) => (b.tiers || []).filter((t) => t.status !== false).map((t) => Number(t.ratePerSqft) || 0)).filter((r) => r > 0);
    const startingRatePerSqft = rates.length ? Math.min(...rates) : null;
    const brandNames = brands.filter((b) => (b.tiers || []).some((t) => t.status !== false)).map((b) => b.name);

    if (categoryId) {
      const cfg2 = await PaintingCategory.findOne({ categoryId }).select('templateIds services').lean();
      const mapped = new Set((cfg2?.services || []).map((x) => String(x.templateId)));
      if (cfg2 && (cfg2.templateIds || []).some((id) => !mapped.has(String(id)))) await syncPaintingServices(categoryId);
    }
    const svcOf = new Map();
    (await PaintingCategory.find(categoryId ? { categoryId } : {}).select('services').lean())
      .forEach((c) => (c.services || []).forEach((x) => svcOf.set(String(x.templateId), String(x.serviceId))));

    const data = templates
      .filter((t) => t.propertyType)
      .map((t) => {
        const interior = (t.rooms || []).filter((r) => r.scope !== 'EXTERIOR');
        const exterior = (t.rooms || []).filter((r) => r.scope === 'EXTERIOR');
        const label = (r) => `${Math.max(1, Number(r.quantity) || 1)} ${r.name}${r.scope === 'BOTH' ? ' (in & out)' : ''}`;
        return {
          id: t.propertyType,
          serviceId: svcOf.get(String(t._id)) || null,
          name: t.name,
          propertyType: t.propertyType,
          thumbnailUrl: t.thumbnailUrl || '',
          description: t.description || '',
          pageDesign: t.pageDesign || {},
          interior: interior.map(label),
          exterior: exterior.map(label),
          // What the customer can book for this property: only what the admin put in its template
          // (a room marked Both counts for interior and exterior).
          scopes: {
            interior: (t.rooms || []).some((r) => r.scope !== 'EXTERIOR'),
            exterior: (t.rooms || []).some((r) => r.scope === 'EXTERIOR' || r.scope === 'BOTH')
          },
          totalAreas: (t.rooms || []).reduce((s, r) => s + Math.max(1, Number(r.quantity) || 1), 0)
        };
      });

    // The category the customer came through: its own banner photo / text lead the painting page.
    let category = null;
    if (categoryId) {
      const c = await Category.findById(categoryId).select('title bannerImage description homeIconUrl').lean();
      if (c) category = { id: c._id, title: c.title, bannerImage: c.bannerImage || '', description: c.description || '' };
    }

    res.status(200).json({ success: true, data, startingRatePerSqft, brands: brandNames, category });
  } catch (error) {
    console.error('[PaintingTemplates] public list error:', error);
    res.status(500).json({ success: false, message: 'Could not load painting packages.' });
  }
};

/**
 * GET /api/admin/painting/consultation-service?categoryId=
 * The survey service of a painting category — the one whose Price Matrix rows hold the consultation
 * fee. Defaults to the first painting category; created on first use.
 */
exports.getConsultationServiceForAdmin = async (req, res) => {
  try {
    const wanted = validId(req.query.categoryId);
    const categories = await listPaintingCategories('_id title slug status');
    const usable = categories.filter((c) => ['active', 'coming_soon'].includes(c.status));
    const category = wanted ? usable.find((c) => String(c._id) === wanted) : usable[0];
    if (!category) {
      return res.status(404).json({ success: false, message: 'There is no painting category yet. Add one in Painting → Categories first.' });
    }
    const service = await getOrCreateSurveyService(category._id);
    res.status(200).json({ success: true, data: { serviceId: service._id, title: service.title, categoryId: category._id, categoryTitle: category.title } });
  } catch (error) {
    console.error('[PaintingSurvey] admin consultation service error:', error);
    res.status(500).json({ success: false, message: 'Could not load the painting survey service.' });
  }
};

/**
 * Painting categories — Admin → Painting → Categories.
 *   GET    /api/admin/painting/categories           the painting categories + their templates, and the
 *                                                    other categories that can be added
 *   PUT    /api/admin/painting/categories/:id       make a category a painting category / set its templates
 *   DELETE /api/admin/painting/categories/:id       stop treating it as a painting category
 */
exports.listPaintingCategoriesAdmin = async (req, res) => {
  try {
    const cfgs = await PaintingCategory.find().lean();
    const cfgByCat = new Map(cfgs.map((c) => [String(c.categoryId), c]));
    const all = await Category.find({ status: { $in: ['active', 'coming_soon', 'inactive'] } })
      .select('title slug status zoneIds homeIconUrl categoryType').populate('zoneIds', 'name').lean();

    const mapped = (c) => ({
      _id: c._id, title: c.title, slug: c.slug, status: c.status, icon: c.homeIconUrl || '',
      zones: (c.zoneIds || []).map((z) => z.name).filter(Boolean),
      templateIds: (cfgByCat.get(String(c._id))?.templateIds || []).map(String),
      configured: true
    });
    const paintingCats = all.filter((c) => cfgByCat.has(String(c._id))).map(mapped);
    const options = all.filter((c) => !cfgByCat.has(String(c._id))).map((c) => ({ _id: c._id, title: c.title, status: c.status }));
    res.status(200).json({ success: true, data: paintingCats, options });
  } catch (error) {
    console.error('[PaintingCategories] list error:', error);
    res.status(500).json({ success: false, message: 'Could not load painting categories.' });
  }
};

// GET /api/admin/painting/property-services — every property of every painting category with the
// normal Service behind it (created on demand), so admin can design its page with the Page Builder.
exports.listPaintingPropertyServices = async (req, res) => {
  try {
    const cats = await PaintingCategory.find().select('categoryId').lean();
    const out = [];
    for (const c of cats) {
      const cat = await Category.findById(c.categoryId).select('title').lean();
      if (!cat) continue;
      const map = await syncPaintingServices(c.categoryId);
      const templates = await PropertyTemplate.find({ _id: { $in: map.map((m) => m.templateId) } }).select('name status').lean();
      templates.forEach((t) => {
        const m = map.find((x) => String(x.templateId) === String(t._id));
        out.push({ templateId: t._id, name: t.name, status: t.status, serviceId: m.serviceId, categoryId: c.categoryId, categoryTitle: cat.title });
      });
    }
    res.status(200).json({ success: true, data: out });
  } catch (error) {
    console.error('[PaintingCategories] property services error:', error);
    res.status(500).json({ success: false, message: 'Could not load the property pages.' });
  }
};

exports.savePaintingCategory = async (req, res) => {
  try {
    const categoryId = validId(req.params.id);
    if (!categoryId) return res.status(400).json({ success: false, message: 'Invalid category.' });
    const category = await Category.findById(categoryId).select('_id').lean();
    if (!category) return res.status(404).json({ success: false, message: 'Category not found.' });
    const templateIds = (Array.isArray(req.body.templateIds) ? req.body.templateIds : []).map(validId).filter(Boolean);
    await PaintingCategory.findOneAndUpdate({ categoryId }, { $set: { templateIds } }, { new: true, upsert: true, setDefaultsOnInsert: true });
    await syncPaintingServices(categoryId);
    const doc = await PaintingCategory.findOne({ categoryId }).lean();
    res.status(200).json({ success: true, message: 'Painting category saved', data: doc });
  } catch (error) {
    console.error('[PaintingCategories] save error:', error);
    res.status(500).json({ success: false, message: 'Could not save the painting category.' });
  }
};

exports.deletePaintingCategory = async (req, res) => {
  try {
    const categoryId = validId(req.params.id);
    if (!categoryId) return res.status(400).json({ success: false, message: 'Invalid category.' });
    const cfg = await PaintingCategory.findOne({ categoryId }).lean();
    if (cfg) await Service.updateMany({ _id: { $in: (cfg.services || []).map((x) => x.serviceId) } }, { $set: { status: 'inactive' } });
    await PaintingCategory.deleteOne({ categoryId });
    res.status(200).json({ success: true, message: 'Removed from painting' });
  } catch (error) {
    console.error('[PaintingCategories] delete error:', error);
    res.status(500).json({ success: false, message: 'Could not remove the painting category.' });
  }
};

// keep the old helper importable from here
exports.isPaintingCategory = isPaintingCategory;
