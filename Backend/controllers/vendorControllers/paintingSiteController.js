const mongoose = require('mongoose');
const PaintingConsultation = require('../../models/PaintingConsultation');
const PaintingQuotation = require('../../models/PaintingQuotation');
const PaintingRateCard = require('../../models/PaintingRateCard');
const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');
const { notifyAdmins } = require('../../services/paintingJobService');
const { MAX_CONFIRM_ACCURACY_M, rulesOf, readPoint, hasPoint, metresBetween } = require('../../utils/paintingSiteCheck');

/** The survey vendor confirms, once and from the spot, where the painting site is. */

// the survey is still on: after the customer accepts, only admin sets the location
const CONFIRMABLE = ['ACCEPTED_BY_VENDOR', 'VENDOR_EN_ROUTE', 'INSPECTION_IN_PROGRESS', 'QUOTE_GENERATED'];

const fail = (res, code, message) => res.status(code).json({ success: false, message });

const mine = (req) => (mongoose.isValidObjectId(req.params.id)
  ? PaintingConsultation.findOne({ _id: req.params.id, vendorId: req.user.id })
  : null);

/** What the vendor form needs: is a confirmation still wanted? Distances are for admin only. */
const view = async (consultation) => {
  const rules = rulesOf(await PaintingRateCard.getCard());
  const confirmed = hasPoint(consultation.siteLocation);
  // a quotation the customer already has was sent without it: never block a correction of it
  const sentBefore = !!(await PaintingQuotation.exists({ consultationId: consultation._id, customerSharedAt: { $ne: null } }));
  return {
    enabled: rules.enabled,
    confirmed,
    confirmedAt: confirmed ? consultation.siteLocation.confirmedAt : null,
    required: rules.enabled && !confirmed && !sentBefore,
    canConfirm: rules.enabled && !confirmed && CONFIRMABLE.includes(consultation.status)
  };
};

/** GET /api/vendors/painting-consultations/:id/site */
exports.getSite = async (req, res) => {
  try {
    const consultation = await mine(req);
    if (!consultation) return fail(res, 404, 'Survey not found');
    res.json({ success: true, data: await view(consultation) });
  } catch (error) {
    console.error('[PaintingSite] get error:', error);
    fail(res, 500, 'Could not load the site location');
  }
};

/** PUT /api/vendors/painting-consultations/:id/site  { lat, lng, accuracy } — from the phone, at the site */
exports.confirmSite = async (req, res) => {
  try {
    const consultation = await mine(req);
    if (!consultation) return fail(res, 404, 'Survey not found');
    if (hasPoint(consultation.siteLocation)) return fail(res, 409, 'The site location is already confirmed. Ask admin if it has to be changed.');
    if (!CONFIRMABLE.includes(consultation.status)) return fail(res, 409, 'The site location can no longer be confirmed here. Ask admin to set it.');

    const point = readPoint(req.body?.lat, req.body?.lng, req.body?.accuracy);
    if (!point) return fail(res, 400, 'Your location was not received. Allow location access and try again.');
    // (the phone app's own location reading comes without an accuracy figure)
    if (point.accuracy !== null && point.accuracy > MAX_CONFIRM_ACCURACY_M) return fail(res, 400, `The GPS signal is weak (about ${point.accuracy} m off). Switch on location, step near a window or outside, and try again.`);

    const [rules, booking, vendor] = await Promise.all([
      PaintingRateCard.getCard().then(rulesOf),
      consultation.bookingId ? Booking.findById(consultation.bookingId).select('address bookingNumber').lean() : null,
      Vendor.findById(req.user.id).select('name businessName').lean()
    ]);
    const pin = readPoint(booking?.address?.lat, booking?.address?.lng);
    const pinDistanceM = pin ? metresBetween(pin, point) : null;
    const byName = vendor?.businessName || vendor?.name || 'Vendor';

    // claimed in one step, so two taps cannot both set it
    const saved = await PaintingConsultation.findOneAndUpdate(
      { _id: consultation._id, vendorId: req.user.id, 'siteLocation.lat': null },
      { $set: { siteLocation: { ...point, confirmedAt: new Date(), confirmedBy: 'vendor', vendorId: req.user.id, byName, pinDistanceM } } },
      { new: true }
    );
    if (!saved) return fail(res, 409, 'The site location is already confirmed.');

    if (pinDistanceM !== null && pinDistanceM > rules.radiusM) {
      await notifyAdmins('Check a painting site location',
        `${byName} confirmed the site of booking ${booking?.bookingNumber || ''} about ${pinDistanceM} m away from the pin the customer booked with. Open the booking to check it.`,
        consultation._id);
    }
    res.json({ success: true, message: 'Site location confirmed.', data: await view(saved) });
  } catch (error) {
    console.error('[PaintingSite] confirm error:', error);
    fail(res, 500, 'Could not save the site location');
  }
};
