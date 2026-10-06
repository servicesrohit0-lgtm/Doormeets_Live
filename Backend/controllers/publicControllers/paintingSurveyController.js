const mongoose = require('mongoose');
const Category = require('../../models/Category');
const Service = require('../../models/Service');

/**
 * GET /api/public/painting/survey-target?zoneId=
 *
 * The user app's painting "Book Survey" flow adds a free site-survey line to the cart. That line
 * needs a real Service (and its Category) to attach to — it used to carry two hard-coded ids from
 * one particular database, so on any other environment the cart answered "Service not found" and
 * the survey could never be booked. This resolves them from the data instead: the active
 * "Painting" category (slug `painting`, preferring one that serves the customer's zone) and its
 * free "Painting Site Survey" service, which is created the first time it is needed.
 */
exports.getPaintingSurveyTarget = async (req, res) => {
  try {
    const zoneId = mongoose.Types.ObjectId.isValid(req.query.zoneId) ? String(req.query.zoneId) : null;

    const candidates = await Category.find({
      status: 'active',
      $or: [{ slug: 'painting' }, { title: /^painting$/i }]
    }).select('_id title slug zoneIds').lean();

    if (candidates.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Painting is not available yet. Please check back soon.'
      });
    }

    const servesZone = (c) => zoneId && (c.zoneIds || []).some((z) => String(z) === zoneId);
    const isGlobal = (c) => !c.zoneIds || c.zoneIds.length === 0;
    const category = candidates.find(servesZone) || candidates.find(isGlobal);
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Painting is not available in your area yet.'
      });
    }

    let service = await Service.findOne({
      categoryId: category._id,
      status: 'active',
      title: /site survey/i
    }).select('_id').lean();

    if (!service) {
      const created = await Service.create({
        title: 'Painting Site Survey',
        categoryId: category._id,
        description: 'Free on-site painting inspection and laser measurement survey.',
        serviceType: 'package_base',
        isConsultation: true,
        status: 'active'
      });
      service = { _id: created._id };
    }

    return res.status(200).json({
      success: true,
      data: { serviceId: service._id, categoryId: category._id, categoryTitle: category.title }
    });
  } catch (error) {
    console.error('[PaintingSurvey] getPaintingSurveyTarget error:', error);
    return res.status(500).json({ success: false, message: 'Could not prepare the painting survey. Please try again.' });
  }
};
