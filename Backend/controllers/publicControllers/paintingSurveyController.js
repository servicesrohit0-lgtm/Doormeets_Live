const mongoose = require('mongoose');
const Category = require('../../models/Category');
const {
  listPaintingCategories,
  getOrCreateSurveyService
} = require('../../utils/paintingSurvey');

const validId = (v) => (mongoose.Types.ObjectId.isValid(v) ? String(v) : null);

/**
 * GET /api/public/painting/estimate/:serviceId?zoneId=
 * The "Get an estimate" options of a painting service for the customer's zone: option groups with photo,
 * finish tag and the approximate price admin set for that zone. `available: false` when the zone has no
 * price for a required group (the service is then not offered there).
 */
exports.getPublicEstimate = async (req, res) => {
  try {
    const serviceId = validId(req.params.serviceId);
    const zoneId = validId(req.query.zoneId);
    if (!serviceId || !zoneId) return res.status(400).json({ success: false, message: 'serviceId and zoneId are required.' });
    const est = await require('../../models/PaintingEstimate').findOne({ serviceId }).lean();
    const data = require('../../utils/paintingEstimate').estimateForZone(est, zoneId);
    if (!data) return res.status(404).json({ success: false, message: 'No estimate for this service.' });
    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('[PaintingEstimate] public error:', error);
    res.status(500).json({ success: false, message: 'Could not load the estimate.' });
  }
};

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

    // Coming soon in the customer's zone: no survey can be booked there yet
    if (zoneId) {
      const full = await Category.findById(category._id).select('status comingSoonZoneIds title').lean();
      if (require('../../utils/categoryZoneStatus').isZoneOnlyComingSoon(full, zoneId)) {
        return res.status(200).json({ success: true, data: { serviceId: null, categoryId: category._id, categoryTitle: category.title, consultationFee: 0, available: false, comingSoon: true } });
      }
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
