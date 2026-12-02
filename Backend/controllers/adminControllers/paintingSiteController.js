const mongoose = require('mongoose');
const PaintingConsultation = require('../../models/PaintingConsultation');
const PaintingRateCard = require('../../models/PaintingRateCard');
const PaintingJob = require('../../models/PaintingJob');
const Booking = require('../../models/Booking');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
const { log, releaseVendorAdvance, vendorAdvanceGivenTo, notify } = require('../../services/paintingJobService');
const { rulesOf, readPoint, hasPoint, metresBetween, flaggedVisits, rejudgeJob, parseLocationText } = require('../../utils/paintingSiteCheck');

/**
 * Admin's side of the painting GPS check: see where the site is and where each work report came from,
 * correct or reset the site location, and release a held vendor advance.
 */

const fail = (res, code, message) => res.status(code).json({ success: false, message });
const adminName = (req) => req.user?.name || 'Admin';

/** The survey, only if it is in this admin's zones (its booking, its job or itself says which). */
const load = async (req, consultationId) => {
  if (!mongoose.isValidObjectId(consultationId)) return null;
  const consultation = await PaintingConsultation.findById(consultationId);
  if (!consultation) return null;
  const scope = await getZoneMatchFilter(req.user, 'zoneId');
  if (!Object.keys(scope).length) return consultation;
  const checks = [
    PaintingJob.exists({ consultationId: consultation._id, ...scope }),
    PaintingConsultation.exists({ _id: consultation._id, ...scope }),
    consultation.bookingId ? Booking.exists({ _id: consultation.bookingId, ...scope }) : null
  ];
  return (await Promise.all(checks)).some(Boolean) ? consultation : null;
};

const view = async (consultation) => {
  const [card, booking, job] = await Promise.all([
    PaintingRateCard.getCard(),
    consultation.bookingId ? Booking.findById(consultation.bookingId).select('address').lean() : null,
    PaintingJob.findOne({ consultationId: consultation._id }).populate('vendorId', 'name businessName').lean()
  ]);
  const rules = rulesOf(card);
  const site = hasPoint(consultation.siteLocation) ? consultation.toObject().siteLocation : null;
  const pin = readPoint(booking?.address?.lat, booking?.address?.lng);
  const reports = (job?.visits || [])
    .filter((v) => v.status === 'done' && v.report?.geo?.status)
    .sort((a, b) => (a.dayKey < b.dayKey ? -1 : 1))
    .map((v) => ({ visitId: v._id, dayKey: v.dayKey, ...v.report.geo }));
  return {
    consultationId: consultation._id,
    rules,
    address: consultation.address?.fullAddress || booking?.address?.addressLine1 || '',
    pin: pin ? { lat: pin.lat, lng: pin.lng } : null,
    site: site ? { ...site, pinDistanceM: pin ? metresBetween(pin, site) : null } : null,
    job: job ? {
      _id: job._id,
      jobNumber: job.jobNumber,
      status: job.status,
      vendorName: job.vendorId?.businessName || job.vendorId?.name || '',
      reports,
      flagged: rules.enabled ? flaggedVisits(job).length : 0,
      advancePercent: Number(card.payoutRules?.vendorAdvancePercent) || 0,
      advanceGiven: job.payout?.settled ? job.payout.earningEarly : vendorAdvanceGivenTo(job)
    } : null
  };
};

/** GET /api/admin/painting/site/:consultationId */
exports.getSite = async (req, res) => {
  try {
    const consultation = await load(req, req.params.consultationId);
    if (!consultation) return fail(res, 404, 'Survey not found');
    res.json({ success: true, data: await view(consultation) });
  } catch (error) {
    console.error('[PaintingSite] admin get error:', error);
    fail(res, 500, 'Could not load the site location');
  }
};

/**
 * PUT /api/admin/painting/site/:consultationId
 * { location: "lat, lng" | maps link }  set it, or  { reset: true }  let the vendor confirm it again
 */
exports.saveSite = async (req, res) => {
  try {
    const consultation = await load(req, req.params.consultationId);
    if (!consultation) return fail(res, 404, 'Survey not found');
    const job = await PaintingJob.findOne({ consultationId: consultation._id });

    if (req.body?.reset) {
      consultation.siteLocation = undefined;
      await consultation.save();
      if (job) {
        log(job, 'ADMIN', adminName(req), 'Site location reset');
        await job.save();
      }
      return res.json({ success: true, message: 'Site location removed. The survey vendor can confirm it again.', data: await view(consultation) });
    }

    const point = parseLocationText(req.body?.location);
    if (!point) return fail(res, 400, 'Enter the location as "latitude, longitude" or paste a Google Maps link that shows them. Short links (maps.app.goo.gl) do not carry them.');
    consultation.siteLocation = { lat: point.lat, lng: point.lng, accuracy: null, confirmedAt: new Date(), confirmedBy: 'admin', vendorId: null, byName: adminName(req), pinDistanceM: null };
    await consultation.save();

    if (job) {
      const rules = rulesOf(await PaintingRateCard.getCard());
      const changed = rejudgeJob(job, point, rules.radiusM);
      log(job, 'ADMIN', adminName(req), 'Site location set', `${point.lat}, ${point.lng}${changed ? ` — ${changed} work report(s) checked again` : ''}`);
      await job.save();
      await releaseVendorAdvance(job._id); // pays only if nothing is held any more
    }
    res.json({ success: true, message: 'Site location saved.', data: await view(consultation) });
  } catch (error) {
    console.error('[PaintingSite] admin save error:', error);
    fail(res, 500, 'Could not save the site location');
  }
};

/** POST /api/admin/painting/jobs/:id/location-ok — admin has checked the flagged reports: release the hold */
exports.approveReports = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Job not found');
    const scope = await getZoneMatchFilter(req.user, 'zoneId');
    const job = await PaintingJob.findOne({ _id: req.params.id, ...scope });
    if (!job) return fail(res, 404, 'Job not found');
    const flagged = flaggedVisits(job);
    if (!flagged.length) return fail(res, 409, 'There is no work report waiting for a location check.');
    flagged.forEach((v) => {
      v.report.geo.clearedAt = new Date();
      v.report.geo.clearedBy = adminName(req);
    });
    log(job, 'ADMIN', adminName(req), 'Location of work reports accepted', flagged.map((v) => v.dayKey).join(', '));
    await job.save();
    const released = await releaseVendorAdvance(job._id);
    if (job.vendorId) notify({ vendorId: job.vendorId, title: 'Location check cleared', message: `Admin accepted the location of your work report(s) for ${job.jobNumber}.`, relatedId: job._id, data: { jobId: job._id } });
    const consultation = await PaintingConsultation.findById(job.consultationId);
    res.json({ success: true, message: released ? 'Accepted. The vendor advance was released.' : 'Accepted.', data: consultation ? await view(consultation) : null });
  } catch (error) {
    console.error('[PaintingSite] approve error:', error);
    fail(res, 500, 'Could not accept the reports');
  }
};
