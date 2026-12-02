const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const Zone = require('../../models/Zone');
const { validationResult } = require('express-validator');
const { BOOKING_STATUS } = require('../../utils/constants');
const { getZoneMatchFilter, addScope } = require('../../utils/adminFilterHelper');

// Booking Management's "All Bookings" list (sort=priority) scans every matching booking's
// _id/status/createdAt to sort pending-first/completed/cancelled-last, then paginates. That scan
// only changes when the filters change, not when the admin just flips pages — so cache the sorted
// id list briefly per filter set and reuse it across page clicks instead of redoing the scan each
// time. Capped size + a short TTL: stale for at most a few seconds, which is fine for paging a list
// that is not expected to change under the admin mid-click.
const PRIORITY_LIST_CACHE = new Map(); // cacheKey -> { ids: [ObjectId...], total, expiresAt }
const PRIORITY_CACHE_TTL_MS = 20000;
const PRIORITY_CACHE_MAX_ENTRIES = 200;
const priorityCacheKey = (req) => {
  const { page, ...rest } = req.query; // page/limit never belong in the key — same filters, any page
  delete rest.limit;
  return `${req.user?._id || req.user?.role || 'anon'}::${JSON.stringify(rest)}`;
};

/**
 * Get all bookings with filters and search
 */
const getAllBookings = async (req, res) => {
  try {
    const {
      status,
      paymentStatus,
      userId,
      vendorId,
      workerId,
      serviceId,
      serviceType,
      bookingKind,
      startDate,
      endDate,
      search,
      vendorSearch,
      userSearch,
      manual,
      page = 1,
      limit = 20
    } = req.query;

    // Build query. A pay-first booking whose payment never happened is not a booking yet.
    const query = { $nor: [{ status: 'awaiting_payment', vendorId: null, paymentStatus: 'pending' }] };

    if (manual === 'true') {
      // Active queue only: pending_admin or sent-to-vendor (requested + assignedByAdmin)
      query.$or = [
        { status: 'pending_admin' },
        { status: 'requested', assignedByAdmin: true }
      ];
    } else if (manual === 'all') {
      // All bookings that ever went through admin assignment flow
      query.$or = [
        { status: 'pending_admin' },
        { status: 'no_vendors' },       // pending_admin cancelled by admin
        { assignedByAdmin: true }       // manually assigned by admin (any status)
      ];

    } else if (status) {
      // Booking status is stored lowercase snake_case everywhere (see utils/constants.js
      // BOOKING_STATUS). Normalise the incoming value and match exactly, so this can use the
      // `status` index — the previous case-insensitive $regex forced a collection scan and
      // existed only to paper over callers sending 'CANCELLED' instead of 'cancelled'.
      query.status = String(status).trim().toLowerCase().replace(/\s+/g, '_');
    }

    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (userId) query.userId = userId;
    if (vendorId) query.vendorId = vendorId;
    if (workerId) query.workerId = workerId;
    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) query.serviceId = serviceId;
    if (bookingKind && ['standard', 'revisit'].includes(String(bookingKind))) query.bookingKind = String(bookingKind);

    // "Vendor wise" / "user wise" filters by typed name or phone — a dropdown of every vendor or
    // customer isn't practical, so these resolve a search term to the matching IDs instead. Only
    // used when the caller didn't already pass an exact vendorId/userId.
    if (!vendorId && vendorSearch && String(vendorSearch).trim()) {
      const Vendor = require('../../models/Vendor');
      const term = String(vendorSearch).trim();
      const ids = await Vendor.find({ $or: [{ name: { $regex: term, $options: 'i' } }, { businessName: { $regex: term, $options: 'i' } }, { phone: { $regex: term, $options: 'i' } }] }).distinct('_id');
      query.vendorId = { $in: ids };
    }
    if (!userId && userSearch && String(userSearch).trim()) {
      const User = require('../../models/User');
      const term = String(userSearch).trim();
      const ids = await User.find({ $or: [{ name: { $regex: term, $options: 'i' } }, { phone: { $regex: term, $options: 'i' } }] }).distinct('_id');
      query.userId = { $in: ids };
    }

    // Filter by the kind of service booked (Service.serviceType: minute_base, package_base, ...).
    // Booking only stores the serviceId, so resolve the matching services first. Normal-service and
    // package bookings share 'package_base' (a Normal template service is stored as package_base).
    if (serviceType) {
      const Service = require('../../models/Service');
      const ids = await Service.find({ serviceType: String(serviceType) }).distinct('_id');
      query.serviceId = { $in: ids };
    }

    if (startDate || endDate) {
      query.scheduledDate = {};
      if (startDate) query.scheduledDate.$gte = new Date(startDate);
      if (endDate) query.scheduledDate.$lte = new Date(endDate);
    }

    // Search by booking number, service name, or the customer's/vendor's own name or phone — the
    // search box just says "Search bookings...", so a customer's name or number has to work too,
    // not only the booking number and service name it used to match.
    // Pushed into $and rather than assigned to query.$or: the `manual` branches above already
    // set a top-level $or, and assigning here would silently replace it — turning a filtered
    // manual-assignment queue into a search across every booking.
    if (search) {
      const term = String(search).trim();
      const digits = term.replace(/\D/g, '');
      const phoneRe = digits.length >= 3 ? new RegExp(digits.length > 10 ? digits.slice(-10) : digits) : new RegExp(term, 'i');
      const User = require('../../models/User');
      const Vendor = require('../../models/Vendor');
      const [matchedUserIds, matchedVendorIds] = await Promise.all([
        User.find({ $or: [{ name: { $regex: term, $options: 'i' } }, { phone: phoneRe }] }).select('_id').limit(500).lean(),
        Vendor.find({ $or: [{ name: { $regex: term, $options: 'i' } }, { businessName: { $regex: term, $options: 'i' } }, { phone: phoneRe }] }).select('_id').limit(500).lean()
      ]);
      query.$and = (query.$and || []).concat([{
        $or: [
          { bookingNumber: { $regex: term, $options: 'i' } },
          { serviceName: { $regex: term, $options: 'i' } },
          ...(matchedUserIds.length ? [{ userId: { $in: matchedUserIds.map((u) => u._id) } }] : []),
          ...(matchedVendorIds.length ? [{ vendorId: { $in: matchedVendorIds.map((v) => v._id) } }] : [])
        ]
      }]);
    }

    // Zone scoping — this admin-facing manual-assign queue had zero zone filtering before,
    // so every admin saw every zone's bookings. Super Admin gets {} (no restriction).
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    if (Object.keys(zoneFilter).length > 0) {
      query.$and = (query.$and || []).concat([zoneFilter]);
    }

    // Optional zone filter chosen in the UI. It narrows within what the admin may already see
    // (the scope filter above still applies), so a zone admin can never widen it by passing
    // another zone's id — that simply returns nothing.
    if (req.query.zoneId && mongoose.Types.ObjectId.isValid(req.query.zoneId)) {
      query.$and = (query.$and || []).concat([{ zoneId: new mongoose.Types.ObjectId(req.query.zoneId) }]);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Exclude heavy Base64 image fields that bloat document size (workPhotos/reachedPhotos
    // can be 1MB+ each). The admin list view doesn't need photo data.
    const heavyFieldsExclusion = '-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails';

    // sort=priority (used by the Booking Management page's "All Bookings" list): active/pending
    // bookings first, completed ones after that, cancelled/no-vendor ones at the very bottom —
    // whatever still needs eyes on it should never be buried under old cancelled bookings. The
    // default list (plain newest-first) is unchanged for every other caller.
    const priorityOf = (status) => (['cancelled', 'no_vendors', 'rejected'].includes(status) ? 3 : status === 'completed' ? 2 : 1);
    const populateChain = (q) => q
      .select(heavyFieldsExclusion)
      .populate('userId', 'name phone email')
      .populate('vendorId', 'name businessName phone')
      .populate('serviceId', 'title iconUrl serviceType')
      .populate('categoryId', 'title slug')
      .populate('zoneId', 'name city')
      .populate('workerId', 'name phone');

    let bookings; let total;
    if (req.query.sort === 'priority') {
      // .find() casts id-filter strings to ObjectId automatically; aggregate()'s $match does not
      // (see utils/adminFilterHelper.js), so this stays on .find() rather than risk a silently-wrong
      // aggregate match. To keep it cheap at any booking count: first fetch just _id/status/createdAt
      // for every match (no populate — light even over thousands of rows), sort+page THOSE, then
      // populate only the one page of full documents that's actually going to be shown. The sorted
      // id list is cached per filter set (see PRIORITY_LIST_CACHE above) so clicking through pages
      // doesn't redo that scan every time.
      const cacheKey = priorityCacheKey(req);
      const cached = PRIORITY_LIST_CACHE.get(cacheKey);
      let orderedIds; let count;
      if (cached && cached.expiresAt > Date.now()) {
        ({ ids: orderedIds, total: count } = cached);
      } else {
        const [light, docCount] = await Promise.all([
          Booking.find(query).select('_id status createdAt').sort({ createdAt: -1 }).limit(5000).lean(),
          Booking.countDocuments(query)
        ]);
        light.sort((a, b) => priorityOf(a.status) - priorityOf(b.status) || new Date(b.createdAt) - new Date(a.createdAt));
        orderedIds = light.map((b) => b._id);
        count = docCount;
        if (PRIORITY_LIST_CACHE.size >= PRIORITY_CACHE_MAX_ENTRIES) {
          PRIORITY_LIST_CACHE.delete(PRIORITY_LIST_CACHE.keys().next().value); // evict the oldest entry
        }
        PRIORITY_LIST_CACHE.set(cacheKey, { ids: orderedIds, total: count, expiresAt: Date.now() + PRIORITY_CACHE_TTL_MS });
      }
      const pageIds = orderedIds.slice(skip, skip + parseInt(limit));
      const pageDocs = pageIds.length
        ? await populateChain(Booking.find({ _id: { $in: pageIds } })).lean()
        : [];
      const byId = new Map(pageDocs.map((d) => [String(d._id), d]));
      bookings = pageIds.map((id) => byId.get(String(id))).filter(Boolean);
      total = count;
    } else {
      [bookings, total] = await Promise.all([
        populateChain(Booking.find(query)).sort({ createdAt: -1 }).skip(skip).limit(parseInt(limit)).lean(),
        Booking.countDocuments(query)
      ]);
    }

    // Completed painting surveys whose painting work is still open are not finished: flag them for the list.
    try {
      const surveys = bookings.filter((b) => b.isConsultation && b.status === 'completed');
      if (surveys.length) {
        const PaintingConsultation = require('../../models/PaintingConsultation');
        const PaintingJob = require('../../models/PaintingJob');
        const cons = await PaintingConsultation.find({ bookingId: { $in: surveys.map((b) => b._id) }, status: 'QUOTE_ACCEPTED' }).select('_id bookingId').lean();
        const jobs = cons.length ? await PaintingJob.find({ consultationId: { $in: cons.map((c) => c._id) } }).select('consultationId status').lean() : [];
        const jobOf = new Map(jobs.map((j) => [String(j.consultationId), j.status]));
        const pending = new Set(cons.filter((c) => !['COMPLETED', 'CANCELLED'].includes(jobOf.get(String(c._id)))).map((c) => String(c.bookingId)));
        bookings.forEach((b) => { if (pending.has(String(b._id))) b.paintingWorkPending = true; });
      }
    } catch (pwErr) {
      console.warn('Could not flag painting work in the booking list:', pwErr.message);
    }

    // The zone's IVR number (if one is assigned), so admin can call the customer through it
    // straight from the list, without opening the booking or looking up the zone separately.
    try {
      const zoneIds = [...new Set(bookings.filter((b) => b.zoneId?._id).map((b) => String(b.zoneId._id)))];
      if (zoneIds.length) {
        const IvrNumber = require('../../models/IvrNumber');
        const agents = await IvrNumber.find({ zoneIds: { $in: zoneIds }, isActive: true }).select('name number zoneIds').lean();
        const byZone = new Map();
        agents.forEach((a) => (a.zoneIds || []).forEach((z) => {
          const key = String(z);
          if (!byZone.has(key)) byZone.set(key, { _id: a._id, name: a.name, number: a.number }); // first active number for that zone
        }));
        bookings.forEach((b) => {
          if (b.zoneId?._id) {
            const agent = byZone.get(String(b.zoneId._id));
            if (agent) b.zoneIvr = agent;
          }
        });
      }
    } catch (ivrErr) {
      console.warn('Could not attach zone IVR numbers to the booking list:', ivrErr.message);
    }

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings. Please try again.'
    });
  }
};

/**
 * Get booking details by ID
 */
const getBookingById = async (req, res) => {
  try {
    const { id } = req.params;

    const booking = await Booking.findById(id)
      .select('+visitOtp +paymentOtp') // customer in-app OTPs (Reached / Work Done) — admin can see them
      .populate('userId', 'name phone email addresses')
      .populate('vendorId', 'name businessName phone email address')
      .populate({
        path: 'serviceId',
        select: 'title description iconUrl images categoryId subCategoryId category subCategory visitingCharges basePrice tax serviceType',
        populate: [
          { path: 'subCategoryId', select: 'title name' },
          { path: 'categoryId', select: 'title name' }
        ]
      })
      .populate('categoryId', 'title name slug')
      .populate('subCategoryId', 'title name')
      .populate('workerId', 'name phone rating totalJobs completedJobs')
      .populate('vendorBillId')
      .populate('zoneId', 'name city state coordinates isActive');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const bObj = booking.toObject();

    // If zoneId was not populated or missing on booking, resolve it
    if (!bObj.zoneId) {
      if (booking.zoneId) {
        bObj.zoneId = await Zone.findById(booking.zoneId).select('name city state coordinates isActive').lean();
      } else if (bObj.address?.lat && bObj.address?.lng) {
        try {
          const { findZoneByLocation } = require('../../services/zoneService');
          const matchedZone = await findZoneByLocation(parseFloat(bObj.address.lat), parseFloat(bObj.address.lng));
          if (matchedZone) {
            bObj.zoneId = matchedZone;
            Booking.updateOne({ _id: bObj._id }, { $set: { zoneId: matchedZone._id } }).exec().catch(() => {});
          }
        } catch (e) {
          console.warn('Could not resolve zone for booking:', e);
        }
      }
    }

    // The zone's active IVR number, if the admin assigned one — so the detail page can show
    // "call via this number" or, if none, that the zone still needs one assigned.
    if (bObj.zoneId?._id) {
      try {
        const IvrNumber = require('../../models/IvrNumber');
        const agent = await IvrNumber.findOne({ zoneIds: bObj.zoneId._id, isActive: true }).select('name number').lean();
        bObj.zoneIvr = agent || null;
      } catch (ivrErr) {
        console.warn('Could not look up the zone IVR number for this booking:', ivrErr.message);
      }
    }

    // 1. Fill missing tax and visiting charges if 0
    if (!bObj.visitingCharges && bObj.serviceId?.visitingCharges) {
      bObj.visitingCharges = bObj.serviceId.visitingCharges;
    }
    // Only estimate tax as 18% of base when the booking's own numbers don't already add up to
    // finalAmount without it — a genuinely tax-free booking (e.g. one entirely covered by
    // basePrice + minCartServiceCharge + instantMarkupCharged, as most current bookings are)
    // has tax correctly stored as 0, and blindly fabricating an 18% line on top of that made the
    // admin breakdown's line items never sum to the Grand Total. This only kicks in for older
    // bookings where tax genuinely wasn't recorded and finalAmount reflects it was charged.
    //
    // extraChargesTotal (vendor-added extras/add-ons via the Vendor Bill, e.g. "Regular switch"
    // added on-site) was missing from knownComponents — any booking with an add-on always failed
    // this reconciliation for a completely unrelated reason (the add-on, not missing tax), which
    // fabricated a fake "GST Tax" line (~18% of basePrice) that had nothing to do with the real
    // gap. Real GST on an add-on already lives inside the VendorBill's own totals, not here.
    // 2. Fetch VendorBill if available for single source of truth
    const VendorBill = require('../../models/VendorBill');
    const bill = bObj.vendorBillId || (await VendorBill.findOne({ bookingId: bObj._id }).lean());

    if (bill) {
      bObj.adminCommission = bill.companyRevenue !== undefined ? bill.companyRevenue : bObj.adminCommission;
      bObj.vendorShare = bill.vendorTotalEarning !== undefined ? bill.vendorTotalEarning : bObj.vendorShare;
      bObj.vendorEarnings = bObj.vendorShare;
      bObj.vendorBill = bill;
      if (bill.grandTotal > 0) {
        const priorReductions = (Number(bObj.promoDiscountAmount) || 0) + (Number(bObj.voucherDiscountAmount) || 0)
          + (Number(bObj.loyaltyDiscountAmount) || 0) + (Number(bObj.walletAmountApplied) || 0);
        bObj.finalAmount = Math.max(0, parseFloat((bill.grandTotal - priorReductions).toFixed(2)));
      }
    }

    if (!bObj.tax && bObj.basePrice && bObj.finalAmount) {
      const originalServiceAmount = bill
        ? (Number(bill.originalServiceBase || 0) + Number(bill.originalGST || 0))
        : (bObj.basePrice || 0);
      const knownComponents = originalServiceAmount
        + (bObj.visitingCharges || 0)
        + (bObj.minCartServiceCharge || 0)
        + (bObj.instantMarkupCharged || 0)
        + (bObj.extraChargesTotal || 0)
        - (bObj.discount || 0)
        - (bObj.promoDiscountAmount || 0)
        - (bObj.voucherDiscountAmount || 0)
        - (bObj.loyaltyDiscountAmount || 0);
      if (Math.round(knownComponents) !== Math.round(bObj.finalAmount)) {
        bObj.tax = Math.round(bObj.basePrice * 0.18);
      }
    }

    // 3. Fallback calculation if adminCommission still isn't populated.
    // booking.vendorShare is set for real at ACCEPT time (acceptBooking's calculatedVendorShare —
    // the vendor's actual configured payout for this exact service), long before the booking ever
    // completes. booking.adminCommission, on the other hand, is ONLY ever written once at real
    // completion (commissionService.js#processBookingCompletion). So an accepted-but-not-yet-
    // completed booking with no VendorBill reaches here with a REAL vendorShare but no
    // adminCommission at all — this used to only kick in when BOTH were missing, which they never
    // both were, so adminCommission stayed unset and the frontend independently guessed a flat
    // 20%-of-finalAmount for it while Vendor Earnings showed the real vendorShare figure right
    // next to it. Two numbers from two unrelated formulas, so Admin Commission + Vendor Earnings
    // never actually summed to Grand Total (e.g. a real ₹1250 vendor share next to a guessed
    // ₹320 "20%" admin share on a ₹1599 booking — ₹1570, not ₹1599).
    // Fix: whenever a real vendorShare is already sitting on the booking, admin's pre-completion
    // estimate is simply whatever's left of finalAmount — the two halves can never disagree.
    // Only fall back to a flat commissionPercentage guess when NEITHER figure exists yet.
    if (!bObj.adminCommission && bObj.finalAmount > 0) {
      if (bObj.vendorShare > 0) {
        bObj.adminCommission = parseFloat((bObj.finalAmount - bObj.vendorShare).toFixed(2));
        bObj.vendorEarnings = bObj.vendorShare;
        bObj.isEstimatedSplit = true;
      } else {
        const Settings = require('../../models/Settings');
        const settings = await Settings.findOne({ type: 'global' }).lean();
        const commPct = settings?.commissionPercentage !== undefined ? settings.commissionPercentage : 20;

        bObj.adminCommission = Math.round(bObj.finalAmount * (commPct / 100));
        bObj.vendorShare = bObj.finalAmount - bObj.adminCommission;
        bObj.vendorEarnings = bObj.vendorShare;
        bObj.isEstimatedSplit = true;
      }
    }

    // Painting survey booking whose painting work is still open: it is not finished (and can be cancelled)
    try {
      const pw = await paintingWorkState(bObj);
      if (pw.pending) { bObj.paintingWorkPending = true; bObj.paintingJobStatus = pw.job?.status || 'NOT_STARTED'; }
    } catch (pwErr) {
      console.warn('Could not read the painting work state:', pwErr.message);
    }

    // Painting site survey: show the vendor's quotation on the booking
    bObj.isPaintingBooking = /paint/i.test(String(bObj.serviceCategory || ''));
    if (bObj.isConsultation) {
      try {
        const PaintingQuotation = require('../../models/PaintingQuotation');
        const PaintingConsultation = require('../../models/PaintingConsultation');
        const cons = await PaintingConsultation.findOne({ bookingId: bObj._id }).select('_id propertyType quotationId estimate').lean();
        if (cons) bObj.isPaintingBooking = true;
        if (cons && cons.estimate) bObj.paintingEstimate = { ...cons.estimate, propertyType: cons.propertyType };
        const q = cons ? await PaintingQuotation.findOne({ consultationId: cons._id }).sort({ createdAt: -1 })
          .select('status summary categoryBreakdown property rooms painterDays jobStartDate discount currentVersion updatedAt').lean() : null;
        if (q) {
          bObj.paintingQuotation = {
            _id: q._id,
            status: q.status,
            propertyType: cons.propertyType,
            summary: q.summary,
            categoryBreakdown: q.categoryBreakdown,
            property: q.property,
            painterDays: q.painterDays,
            jobStartDate: q.jobStartDate,
            discount: q.discount,
            rooms: (q.rooms || []).map((r) => ({ name: r.name, scope: r.scope, sqft: r.sqft, pricing: r.pricing })),
            updatedAt: q.updatedAt
          };
        }
      } catch (qErr) {
        console.warn('Could not load the painting quotation for booking:', qErr.message);
      }
    }

    res.status(200).json({
      success: true,
      data: bObj
    });
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking. Please try again.'
    });
  }
};

/**
 * Cancel booking (admin)
 */
/**
 * A painting site-survey booking turns `completed` as soon as the survey is done, but the painting itself (the work the
 * customer accepted the quote for) is not. While that work is still open the booking is NOT finished: the admin must
 * still see it as in progress and be able to cancel it.
 * Returns { pending, consultation, job } ; pending = the quote was accepted and the job is not completed / cancelled.
 */
const paintingWorkState = async (booking) => {
  if (!booking || !booking.isConsultation) return { pending: false };
  const PaintingConsultation = require('../../models/PaintingConsultation');
  const PaintingJob = require('../../models/PaintingJob');
  const consultation = await PaintingConsultation.findOne({ bookingId: booking._id }).select('_id status quotationId');
  if (!consultation || consultation.status !== 'QUOTE_ACCEPTED') return { pending: false, consultation };
  const job = await PaintingJob.findOne({ consultationId: consultation._id });
  const pending = !job || !['COMPLETED', 'CANCELLED'].includes(job.status);
  return { pending, consultation, job };
};

const cancelBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const { cancellationReason } = req.body;

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.status === BOOKING_STATUS.CANCELLED) {
      return res.status(400).json({
        success: false,
        message: 'Booking is already cancelled'
      });
    }

    // A completed painting SURVEY whose painting work is still open can be cancelled: the survey itself was
    // delivered (its payment / the partner's fee are left as they are), the painting work is what is cancelled.
    const paintWork = booking.status === BOOKING_STATUS.COMPLETED ? await paintingWorkState(booking) : { pending: false };
    const cancelPaintingWorkOnly = booking.status === BOOKING_STATUS.COMPLETED && paintWork.pending;

    if (booking.status === BOOKING_STATUS.COMPLETED && !cancelPaintingWorkOnly) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel completed booking'
      });
    }

    if (cancelPaintingWorkOnly) {
      try {
        if (paintWork.job) {
          paintWork.job.status = 'CANCELLED';
          await paintWork.job.save();
          // an advance already given to the painting vendor becomes their due
          await require('../../services/paintingJobService').recoverVendorAdvance(paintWork.job._id);
        }
        if (paintWork.consultation?.quotationId) {
          await require('../../models/PaintingQuotation').updateOne({ _id: paintWork.consultation.quotationId }, { $set: { status: 'CUSTOMER_REJECTED' } });
        }
        await require('../../models/PaintingConsultation').updateOne({ _id: paintWork.consultation._id }, { $set: { status: 'QUOTE_DECLINED' } });
      } catch (pwErr) {
        console.error('[AdminCancel] Could not cancel the painting work:', pwErr);
        return res.status(500).json({ success: false, message: 'Could not cancel the painting work. Please try again.' });
      }
    }

    // Update booking
    const isPendingAdmin = booking.status === 'pending_admin';
    booking.status = BOOKING_STATUS.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancelledBy = 'admin';
    booking.cancellationReason = cancellationReason || (isPendingAdmin ? 'Currently no vendor online (Declined by admin)' : 'Cancelled by admin');

    // Refund Loyalty Points if any were redeemed
    if (booking.loyaltyPointsRedeemed > 0 && !booking.loyaltyPointsRefunded) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        await User.findByIdAndUpdate(booking.userId, { $inc: { loyaltyPoints: booking.loyaltyPointsRedeemed } });
        
        await Transaction.create({
          userId: booking.userId,
          type: 'refund',
          amount: booking.loyaltyPointsRedeemed,
          status: 'completed',
          paymentMethod: 'system',
          description: `Refunded ${booking.loyaltyPointsRedeemed} Loyalty Points for booking #${booking.bookingNumber} (admin cancellation)`,
          bookingId: booking._id,
          metadata: { type: 'loyalty_points', pointsRefunded: booking.loyaltyPointsRedeemed }
        });
        booking.loyaltyPointsRefunded = true;
      } catch (refErr) {
        console.error('[AdminCancel] Error refunding loyalty points:', refErr);
      }
    }

    // Refund Wallet Amount if any was applied
    if (booking.walletAmountApplied > 0 && booking.walletAmountRefunded !== true) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        await User.findByIdAndUpdate(booking.userId, { $inc: { 'wallet.balance': booking.walletAmountApplied } });

        await Transaction.create({
          userId: booking.userId,
          type: 'credit',
          amount: booking.walletAmountApplied,
          status: 'completed',
          paymentMethod: 'wallet',
          description: `Refund of ₹${booking.walletAmountApplied} wallet balance for booking #${booking.bookingNumber} (admin cancellation)`,
          bookingId: booking._id,
          balanceAfter: (await User.findById(booking.userId)).wallet?.balance || 0
        });
        booking.walletAmountRefunded = true;
      } catch (walletErr) {
        console.error('[AdminCancel] Error refunding wallet amount:', walletErr);
      }
    }
    // Refund upfront payment to user's wallet if payment was successful (not for a survey that was already delivered)
    if (!cancelPaintingWorkOnly) try {
      const { refundBookingToWallet } = require('../../utils/bookingRefund');
      const refundAmt = await refundBookingToWallet(booking, {
        reason: `Refund of ₹${booking.finalAmount} for booking #${booking.bookingNumber} (${booking.serviceName || 'Service'}) (admin cancellation)`
      });
      if (refundAmt > 0) {
        console.log(`[AdminCancel] Refunded upfront payment of ₹${refundAmt} to user ${booking.userId} wallet.`);
      }
    } catch (refundErr) {
      console.error('[AdminCancel] Error refunding upfront payment to wallet:', refundErr);
    }

    // Refund vendor acceptance fee (lead fee) on cancellation (the partner did the survey: not refunded then)
    if (!cancelPaintingWorkOnly) try {
      const { refundVendorLeadFee } = require('./vendorBookingController');
      await refundVendorLeadFee(booking._id);
    } catch (refundErr) {
      console.error('[AdminCancelBooking] Error refunding vendor lead fee:', refundErr);
    }

    await booking.save();

    // Release the promo's reserved usage slot — the booking will not be fulfilled either way
    // (cancelled, or no vendor available), so a customer's/global promo redemption shouldn't be
    // permanently burned by it.
    if (booking.promoApplied && booking.promoCodeId) {
      try {
        const { releasePromoUsage } = require('../../utils/promoValidator');
        await releasePromoUsage(booking.promoCodeId);
      } catch (promoReleaseErr) {
        console.error('[AdminCancel] Error releasing promo usage:', promoReleaseErr);
      }
    }

    if (booking.voucherApplied && booking.voucherId) {
      try {
        const { releaseVoucherUsage } = require('../../utils/voucherValidator');
        await releaseVoucherUsage(booking.voucherId, booking.userId);
      } catch (voucherReleaseErr) {
        console.error('[AdminCancel] Error releasing voucher usage:', voucherReleaseErr);
      }
    }

    // Notify everyone attached to this booking of the status change.
    //
    // The vendor half of this used to be missing entirely: an admin cancelling a job a vendor
    // had already accepted told only the customer, so the vendor kept the job on their board and
    // could travel to the address for work that no longer existed. Mirrors the user-cancel path
    // in userBookingController.js.
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: booking.status,
          message: isPendingAdmin ? 'Currently no vendor online.' : 'Booking cancelled by admin.'
        });

        const cancelPayload = {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          message: `Booking #${booking.bookingNumber} has been cancelled by admin.`
        };

        if (booking.vendorId) {
          io.to(`vendor_${booking.vendorId}`).emit('booking_cancelled', cancelPayload);
          io.to(`vendor_${booking.vendorId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status
          });
        }

        if (booking.workerId) {
          io.to(`worker_${booking.workerId}`).emit('booking_cancelled', {
            ...cancelPayload,
            message: `Job #${booking.bookingNumber} has been cancelled by admin.`
          });
          io.to(`worker_${booking.workerId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status
          });
        }

        // Clear it from the board of every vendor who was offered it but hadn't accepted.
        (booking.notifiedVendors || []).forEach(vId => {
          io.to(`vendor_${vId}`).emit('booking_cancelled', cancelPayload);
          io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id.toString() });
        });
      }
    } catch (socketErr) {
      console.error('[AdminCancel] Socket notification error:', socketErr);
    }

    // Push/in-app notification for the assigned vendor and worker — a socket event only reaches
    // them if the app is open.
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      const reasonSuffix = cancellationReason ? ` Reason: ${cancellationReason}` : '';

      if (booking.vendorId) {
        await createNotification({
          vendorId: booking.vendorId,
          type: 'booking_cancelled',
          title: 'Booking Cancelled',
          message: `Booking ${booking.bookingNumber} has been cancelled by admin.${reasonSuffix}`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_cancelled',
            bookingId: booking._id.toString(),
            link: `/vendor/booking/${booking._id}`
          }
        });
      }

      if (booking.workerId) {
        await createNotification({
          workerId: booking.workerId,
          type: 'booking_cancelled',
          title: 'Job Cancelled',
          message: `Job ${booking.bookingNumber} has been cancelled by admin.${reasonSuffix}`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_cancelled',
            bookingId: booking._id.toString(),
            link: `/worker/booking/${booking._id}`
          }
        });
      }
    } catch (notifyErr) {
      console.error('[AdminCancel] Vendor/worker notification error:', notifyErr);
    }

    // Expire any outstanding vendor offers so the job can't still be accepted after cancellation.
    try {
      const BookingRequest = require('../../models/BookingRequest');
      await BookingRequest.updateMany(
        { bookingId: booking._id, status: { $in: ['PENDING', 'VIEWED'] } },
        { $set: { status: 'EXPIRED' } }
      );
    } catch (brErr) {
      console.error('[AdminCancel] Failed to expire BookingRequests:', brErr);
    }

    // ── Update Vendor Performance Stats & Availability ──
    if (booking.vendorId) {
      try {
        const { updateVendorStats } = require('../../utils/vendorStatsHelper');
        updateVendorStats(booking.vendorId);

        // Also free up the vendor's availability so they appear online to new users
        const Vendor = require('../../models/Vendor');
        await Vendor.findByIdAndUpdate(booking.vendorId, {
          availability: 'AVAILABLE',
          workStatus: 'available',
          availabilityStatus: 'ONLINE',
          reservedFrom: null,
          reservedBookingId: null
        });
        await Vendor.updateWorkStatus(booking.vendorId);
      } catch (statsErr) {
        console.error('Error updating vendor stats after admin cancellation:', statsErr);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully',
      data: booking
    });
  } catch (error) {
    console.error('Cancel booking error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to cancel booking. Please try again.'
    });
  }
};

/**
 * The "Booking Management" page's overview: today's/this month's booking count vs last month
 * (like-for-like, same number of days so far), a week-by-week comparison for the chart, and the
 * bookings that need an admin's attention right now (no vendor yet, sent to a vendor but not
 * accepted yet, or a cancellation request awaiting a decision) — pending ones first.
 * Zone-scoped: a zone admin only sees their own zone's numbers and queue, same as the main list.
 */
const getManagementOverview = async (req, res) => {
  try {
    const tz = 'Asia/Kolkata';
    const IST_OFFSET_MS = 5.5 * 3600 * 1000;
    const toIstWallClock = (d) => new Date(d.getTime() + IST_OFFSET_MS); // read y/m/d of IST "now" using UTC getters
    const fromIstWallClock = (d) => new Date(d.getTime() - IST_OFFSET_MS); // turn an IST wall-clock instant back into the real UTC instant

    const nowIst = toIstWallClock(new Date());
    const y = nowIst.getUTCFullYear();
    const m = nowIst.getUTCMonth();
    const dayOfMonthNow = nowIst.getUTCDate();

    const startOfToday = fromIstWallClock(new Date(Date.UTC(y, m, dayOfMonthNow)));
    const startOfTomorrow = fromIstWallClock(new Date(Date.UTC(y, m, dayOfMonthNow + 1)));
    const startOfThisMonth = fromIstWallClock(new Date(Date.UTC(y, m, 1)));
    const startOfLastMonth = fromIstWallClock(new Date(Date.UTC(y, m - 1, 1)));
    const startOfNextMonth = fromIstWallClock(new Date(Date.UTC(y, m + 1, 1)));
    const daysInLastMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const comparableDayLastMonth = Math.min(dayOfMonthNow, daysInLastMonth);
    // same number of days as "this month so far", so the % change is a fair like-for-like
    const endOfComparableLastMonth = fromIstWallClock(new Date(Date.UTC(y, m - 1, comparableDayLastMonth + 1)));

    // This week (Mon-Sun, IST) vs last week, so "check last week" works even mid-month.
    const weekdayOfToday = (nowIst.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
    const startOfThisWeek = fromIstWallClock(new Date(Date.UTC(y, m, dayOfMonthNow - weekdayOfToday)));
    const startOfLastWeek = fromIstWallClock(new Date(Date.UTC(y, m, dayOfMonthNow - weekdayOfToday - 7)));
    const startOfNextWeek = fromIstWallClock(new Date(Date.UTC(y, m, dayOfMonthNow - weekdayOfToday + 7)));
    const dateKeyForWeekOffset = (daysFromThisWeekStart) => {
      const d = new Date(Date.UTC(y, m, dayOfMonthNow - weekdayOfToday + daysFromThisWeekStart));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    };

    // Last 6 months (including this one), for the month-wise trend.
    const MONTHS_BACK = 6;
    const startOfMonthlyRange = fromIstWallClock(new Date(Date.UTC(y, m - (MONTHS_BACK - 1), 1)));
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // A pay-first booking whose payment never happened never became a real booking — same rule
    // as the main list (getAllBookings above).
    const nor = { $nor: [{ status: 'awaiting_payment', vendorId: null, paymentStatus: 'pending' }] };
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    const baseMatch = { ...nor, ...zoneFilter };

    const [todayCount, thisMonthCount, lastMonthComparableCount, lastMonthFullCount, weekly, daily, monthly, pendingAdminCount, cancelRequestCount, awaitingAcceptCount] = await Promise.all([
      Booking.countDocuments({ ...baseMatch, createdAt: { $gte: startOfToday, $lt: startOfTomorrow } }),
      Booking.countDocuments({ ...baseMatch, createdAt: { $gte: startOfThisMonth, $lt: startOfTomorrow } }),
      Booking.countDocuments({ ...baseMatch, createdAt: { $gte: startOfLastMonth, $lt: endOfComparableLastMonth } }),
      Booking.countDocuments({ ...baseMatch, createdAt: { $gte: startOfLastMonth, $lt: startOfThisMonth } }),
      Booking.aggregate([
        { $match: { ...baseMatch, createdAt: { $gte: startOfLastMonth, $lt: startOfNextMonth } } },
        { $project: {
          monthKey: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: tz } },
          day: { $dayOfMonth: { date: '$createdAt', timezone: tz } }
        } },
        { $addFields: { week: { $ceil: { $divide: ['$day', 7] } } } },
        { $group: { _id: { monthKey: '$monthKey', week: '$week' }, count: { $sum: 1 } } }
      ]),
      // Day-wise: this week vs last week, bucketed by calendar date (IST) then mapped to a weekday below.
      Booking.aggregate([
        { $match: { ...baseMatch, createdAt: { $gte: startOfLastWeek, $lt: startOfNextWeek } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, count: { $sum: 1 } } }
      ]),
      // Month-wise: a plain trend over the last few months (not a this-vs-last pair).
      Booking.aggregate([
        { $match: { ...baseMatch, createdAt: { $gte: startOfMonthlyRange, $lt: startOfNextMonth } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: tz } }, count: { $sum: 1 } } }
      ]),
      Booking.countDocuments({ ...baseMatch, status: 'pending_admin' }),
      Booking.countDocuments({ ...baseMatch, cancelRequestStatus: 'pending' }),
      Booking.countDocuments({ ...baseMatch, status: 'requested', assignedByAdmin: true })
    ]);

    const monthChangePercent = lastMonthComparableCount > 0
      ? Math.round(((thisMonthCount - lastMonthComparableCount) / lastMonthComparableCount) * 1000) / 10
      : (thisMonthCount > 0 ? 100 : 0);

    const pad2 = (n) => String(n).padStart(2, '0');
    const thisMonthKey = `${y}-${pad2(m + 1)}`;
    const lastMonthStartUtc = new Date(Date.UTC(y, m - 1, 1));
    const lastMonthKey = `${lastMonthStartUtc.getUTCFullYear()}-${pad2(lastMonthStartUtc.getUTCMonth() + 1)}`;
    const byKey = new Map(weekly.map((w) => [`${w._id.monthKey}_${w._id.week}`, w.count]));
    const weeklySeries = [1, 2, 3, 4, 5].map((week) => ({
      week,
      thisMonth: byKey.get(`${thisMonthKey}_${week}`) || 0,
      lastMonth: byKey.get(`${lastMonthKey}_${week}`) || 0
    }));

    // Day-wise: Mon..Sun, this week vs the same weekday last week.
    const dailyByDate = new Map(daily.map((d) => [d._id, d.count]));
    const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const dailySeries = WEEKDAY_LABELS.map((label, i) => ({
      day: label,
      thisWeek: dailyByDate.get(dateKeyForWeekOffset(i)) || 0,
      lastWeek: dailyByDate.get(dateKeyForWeekOffset(i - 7)) || 0
    }));

    // Month-wise: a straightforward trend, oldest to newest.
    const monthlyByKey = new Map(monthly.map((mo) => [mo._id, mo.count]));
    const monthlySeries = Array.from({ length: MONTHS_BACK }, (_, i) => {
      const offset = i - (MONTHS_BACK - 1); // e.g. -5 .. 0
      const d = new Date(Date.UTC(y, m + offset, 1));
      const key = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
      return { month: `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`, count: monthlyByKey.get(key) || 0 };
    });

    // Needs an admin's decision right now: no vendor found yet (top priority — the customer is
    // waiting with nobody on the job), a cancellation request waiting on approve/reject, or a
    // booking admin sent to a vendor who hasn't accepted it yet. `no_vendors` is a terminal,
    // already-cancelled state (see getAllBookings above), so it is not "needs action".
    const heavyFieldsExclusion = '-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails';
    const actionMatch = {
      ...baseMatch,
      $or: [
        { status: 'pending_admin' },
        { cancelRequestStatus: 'pending' },
        { status: 'requested', assignedByAdmin: true }
      ]
    };
    const actionItems = await Booking.find(actionMatch)
      .select(heavyFieldsExclusion)
      .populate('userId', 'name phone email')
      .populate('vendorId', 'name businessName phone')
      .populate('serviceId', 'title iconUrl serviceType')
      .populate('categoryId', 'title slug')
      .populate('zoneId', 'name city')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    const priorityOf = (b) => (b.status === 'pending_admin' ? 1 : b.cancelRequestStatus === 'pending' ? 2 : 3);
    actionItems.sort((a, b) => priorityOf(a) - priorityOf(b) || new Date(b.createdAt) - new Date(a.createdAt));
    actionItems.forEach((b) => { b.actionReason = b.status === 'pending_admin' ? 'no_vendor' : b.cancelRequestStatus === 'pending' ? 'cancel_request' : 'awaiting_vendor_accept'; });

    res.status(200).json({
      success: true,
      stats: {
        todayCount,
        thisMonthCount,
        lastMonthComparableCount,
        lastMonthFullCount,
        monthChangePercent,
        comparableDayLastMonth
      },
      weeklySeries,
      dailySeries,
      monthlySeries,
      actionRequired: {
        total: actionItems.length,
        pendingAdminCount,
        cancelRequestCount,
        awaitingAcceptCount,
        items: actionItems
      }
    });
  } catch (error) {
    console.error('Get booking management overview error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the booking management overview.' });
  }
};

/**
 * Get booking analytics
 */
const getBookingAnalytics = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.createdAt = {};
      if (startDate) dateFilter.createdAt.$gte = new Date(startDate);
      if (endDate) dateFilter.createdAt.$lte = new Date(endDate);
    }

    // Zone scoping — merged into every $match below via the dateFilter spread. Super Admin
    // gets {} (no restriction).
    addScope(dateFilter, await getZoneMatchFilter(req.user, 'zoneId'));

    // Total bookings
    const totalBookings = await Booking.countDocuments(dateFilter);

    // Bookings by status
    const bookingsByStatus = await Booking.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    // Bookings by payment status
    const bookingsByPaymentStatus = await Booking.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$paymentStatus',
          count: { $sum: 1 },
          totalAmount: { $sum: '$finalAmount' }
        }
      }
    ]);

    // Revenue analytics
    const revenueStats = await Booking.aggregate([
      {
        $match: {
          ...dateFilter,
          paymentStatus: 'success'
        }
      },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$finalAmount' },
          totalBookings: { $sum: 1 },
          averageBookingValue: { $avg: '$finalAmount' }
        }
      }
    ]);

    // Daily bookings trend (last 30 days)
    const dailyTrend = await Booking.aggregate([
      {
        $match: {
          ...dateFilter,
          createdAt: {
            $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
          }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          count: { $sum: 1 },
          revenue: { $sum: '$finalAmount' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalBookings,
        bookingsByStatus: bookingsByStatus.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        bookingsByPaymentStatus: bookingsByPaymentStatus.reduce((acc, item) => {
          acc[item._id] = {
            count: item.count,
            totalAmount: item.totalAmount
          };
          return acc;
        }, {}),
        revenue: revenueStats[0] || {
          totalRevenue: 0,
          totalBookings: 0,
          averageBookingValue: 0
        },
        dailyTrend
      }
    });
  } catch (error) {
    console.error('Get booking analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch analytics. Please try again.'
    });
  }
};

// An admin zone broadcast stays open for the same window as a normal auto-dispatch search
// (Settings.waveDuration, default 60s) before it falls back to the manual queue.
const getBroadcastWindowMs = async () => {
  try {
    const Settings = require('../../models/Settings');
    const g = await Settings.findOne({ type: 'global' }).select('waveDuration').lean();
    return ((g && g.waveDuration) || 60) * 1000;
  } catch (e) {
    return 60 * 1000;
  }
};

/**
 * Broadcast a pending_admin booking to EVERY eligible vendor in its zone (admin).
 * Eligibility is the same zone + category + all-sub-category rule auto-dispatch uses, but with
 * no radius / online / slot filtering: the point is to reach the whole zone. First vendor to
 * accept wins through acceptBooking's atomic claim.
 */
// Statuses in which an accepted partner can still be taken off a booking (work not started).
const REPLACEABLE_PARTNER_STATUSES = ['accepted', 'confirmed', 'assigned', 'journey_started', 'awaiting_payment', 'requested'];

// Returns an error message, or null when the booking's accepted partner may be replaced.
const checkAcceptedPartnerReplaceable = (booking, penaltyAmount) => {
  if (!REPLACEABLE_PARTNER_STATUSES.includes(booking.status)) {
    return `This booking is already "${booking.status}" — the partner has started the work, so they can no longer be replaced.`;
  }
  const pen = Number(penaltyAmount);
  if (penaltyAmount !== undefined && penaltyAmount !== null && penaltyAmount !== '' && (!Number.isFinite(pen) || pen < 0 || pen > 100000)) {
    return 'Penalty must be a valid amount (₹0 or more).';
  }
  return null;
};

/**
 * Take a booking off the partner who already accepted it (admin assigned someone else, or
 * re-broadcast it): unfreeze their lead fee, charge the optional penalty from their wallet, free
 * their availability and tell them. Resets the accept-related fields on `booking` in memory — the
 * caller saves it. Returns the penalty result ({ penalty, fromWallet, shortfall }) or null.
 */
const detachAcceptedPartner = async (req, booking, { penaltyAmount, penaltyReason } = {}) => {
  const prevVendorId = booking.vendorId;
  let penaltyResult = null;

  // Money first. The lead fee goes back BEFORE the penalty is taken, so the penalty is measured
  // against the vendor's balance including the returned fee (not a needless shortfall into dues).
  const pen = Math.round((Number(penaltyAmount) || 0) * 100) / 100;
  const { releaseLeadFeeHold } = require('../../services/leadFeeHoldService');
  await releaseLeadFeeHold(booking._id, 'admin', prevVendorId).catch((holdErr) => {
    console.error('[ReplacePartner] Lead fee unfreeze for previous vendor failed:', holdErr);
  });
  if (pen > 0) {
    penaltyResult = await require('../../services/vendorPenaltyService').chargeVendorPenalty({
      vendorId: prevVendorId,
      booking,
      amount: pen,
      reason: String(penaltyReason || '').trim().slice(0, 200)
    }).catch((penErr) => {
      console.error('[ReplacePartner] Penalty on previous vendor failed:', penErr);
      return null;
    });
  }

  booking.workerId = null;
  booking.acceptedAt = null;
  booking.assignedAt = null;
  booking.journeyStartedAt = null;
  booking.isSelfJob = false;

  // Nothing below changes what admin sees, so don't make admin wait for it. Delayed a moment so the
  // caller has saved the booking off this vendor before their work status is recalculated.
  setTimeout(() => (async () => {
    try {
      const Vendor2 = require('../../models/Vendor');
      await Vendor2.findByIdAndUpdate(prevVendorId, { availability: 'AVAILABLE' });
      await Vendor2.updateWorkStatus(prevVendorId);
    } catch (availErr) {
      console.error('[ReplacePartner] Could not free previous vendor availability:', availErr);
    }
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        vendorId: prevVendorId,
        type: 'booking_cancelled',
        title: 'Booking Reassigned',
        message: `Booking ${booking.bookingNumber} was given to another partner by admin.` +
          (penaltyResult ? ` A penalty of ₹${penaltyResult.penalty} was deducted from your wallet.` : '') +
          ' Your lead fee has been returned.',
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'booking_cancelled', bookingId: booking._id.toString(), link: '/vendor/wallet' }
      });
      const io = req.app.get('io');
      if (io) {
        io.to(`vendor_${String(prevVendorId)}`).emit('booking_cancelled', {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          message: 'Admin reassigned this booking to another partner.'
        });
      }
    } catch (notifErr) {
      console.error('[ReplacePartner] Previous vendor notification failed:', notifErr);
    }
  })().catch((e) => console.error('[ReplacePartner] background tasks failed:', e)), 2000);

  return penaltyResult;
};

const broadcastToZone = async (req, res) => {
  try {
    const { id } = req.params;
    const Vendor = require('../../models/Vendor');
    const BookingRequest = require('../../models/BookingRequest');
    const Category = require('../../models/Category');
    const { findQualifiedVendorIds } = require('../../services/vendorMatchService');

    const { penaltyAmount, penaltyReason } = req.body || {};

    const booking = await Booking.findById(id).populate('serviceId');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    if (booking.bookingKind === 'revisit') {
      return res.status(400).json({
        success: false,
        message: 'Revisits cannot be broadcast. Select the same or another eligible vendor manually.'
      });
    }
    // Awaiting manual assignment, OR a partner already accepted it and admin wants it re-broadcast.
    const replacingAccepted = !!(booking.vendorId && booking.acceptedAt && booking.status !== 'pending_admin');
    if (booking.status !== 'pending_admin' && !replacingAccepted) {
      return res.status(400).json({
        success: false,
        message: 'Only bookings awaiting manual assignment, or already accepted but not started, can be broadcast to the zone.'
      });
    }
    if (replacingAccepted) {
      const replaceError = checkAcceptedPartnerReplaceable(booking, penaltyAmount);
      if (replaceError) return res.status(400).json({ success: false, message: replaceError });
    }
    const prevVendorId = replacingAccepted ? booking.vendorId : null;
    const claimFromStatus = booking.status;

    // Resolve the zone (same fallback getBookingById uses for older bookings).
    let zone = null;
    if (booking.zoneId) {
      zone = await Zone.findById(booking.zoneId).select('name city').lean();
    } else if (booking.address?.lat && booking.address?.lng) {
      const { findZoneByLocation } = require('../../services/zoneService');
      zone = await findZoneByLocation(parseFloat(booking.address.lat), parseFloat(booking.address.lng));
    }
    if (!zone) {
      return res.status(400).json({
        success: false,
        message: 'This booking has no service zone, so it cannot be broadcast. Assign a vendor manually.'
      });
    }

    const zoneScope = req.zoneScope;
    if (zoneScope && !zoneScope.isSuperAdmin && !zoneScope.zoneIds.includes(zone._id.toString())) {
      return res.status(403).json({ success: false, message: 'This booking does not belong to your assigned zone.' });
    }

    const service = booking.serviceId;
    if (!service) {
      return res.status(400).json({ success: false, message: 'Service for this booking no longer exists.' });
    }
    const categoryId = booking.categoryId || service.categoryId;
    const category = categoryId ? await Category.findById(categoryId).select('title minWalletBalance').lean() : null;

    const qualifiedIds = await findQualifiedVendorIds({
      service,
      category,
      categoryTitle: category ? category.title : booking.serviceCategory,
      zone,
      brandName: booking.brandName,
      requiredSubCategoryIds: booking.requiredSubCategoryIds,
      isConsultation: booking.isConsultation
    });

    // Broadcast stays inside THIS booking's zone (qualified vendors are zone-matched above); the
    // partner being replaced is left out so they cannot immediately re-accept it.
    const vendors = qualifiedIds.length
      ? await Vendor.find({
          _id: prevVendorId ? { $in: qualifiedIds, $nin: [prevVendorId] } : { $in: qualifiedIds },
          isActive: true
        }).select('_id').lean()
      : [];

    if (vendors.length === 0) {
      return res.status(404).json({
        success: false,
        code: 'NO_VENDORS_IN_ZONE',
        message: `No eligible vendors found in ${zone.name || 'this zone'} for this service. Assign a vendor manually.`
      });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + (await getBroadcastWindowMs()));
    const vendorIds = vendors.map(v => v._id);

    // Take the job off the accepted partner first (lead fee back, optional penalty).
    let penaltyResult = null;
    if (replacingAccepted) {
      penaltyResult = await detachAcceptedPartner(req, booking, { penaltyAmount, penaltyReason });
    }

    // Atomic <current status> -> searching so a double-click can't broadcast twice.
    const claimed = await Booking.findOneAndUpdate(
      { _id: booking._id, status: claimFromStatus },
      {
        $set: {
          status: 'searching',
          vendorId: null,
          assignedByAdmin: false,
          ...(replacingAccepted ? { workerId: null, acceptedAt: null, assignedAt: null, journeyStartedAt: null, isSelfJob: false } : {}),
          zoneId: zone._id,
          notifiedVendors: vendorIds,
          potentialVendors: vendorIds.map(v => ({ vendorId: v, distance: 0, wave: 1 })),
          currentWave: 1,
          waveStartedAt: now,
          expiresAt,
          adminBroadcastAt: now,
          cancellationReason: null
        },
        $inc: { adminBroadcastCount: 1 }
      },
      { new: true }
    );
    if (!claimed) {
      return res.status(409).json({ success: false, message: 'Booking is no longer awaiting assignment.' });
    }

    const BookingRequestModel = BookingRequest;
    await BookingRequestModel.deleteMany({ bookingId: booking._id });
    await BookingRequestModel.insertMany(
      vendorIds.map(vendorId => ({
        bookingId: booking._id,
        vendorId,
        status: 'PENDING',
        wave: 1,
        sentAt: now,
        expiresAt
      })),
      { ordered: false }
    );

    // Socket + DB notification + FCM push per vendor (same path as auto-dispatch).
    try {
      const { getScheduler } = require('../../services/bookingScheduler');
      const scheduler = getScheduler();
      if (scheduler) {
        await scheduler.notifyVendors(claimed, claimed.potentialVendors);
      }
    } catch (notifyErr) {
      console.error('[BroadcastToZone] Vendor notification error:', notifyErr);
    }

    try {
      const io = req.app.get('io');
      if (io) {
        const payload = {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          status: 'searching',
          message: 'Your request has been sent to all service providers in your area.'
        };
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', payload);
        io.to(`booking_${booking._id.toString()}`).emit('booking_updated', payload);
      }
    } catch (socketErr) {
      console.error('[BroadcastToZone] Socket error:', socketErr);
    }

    return res.status(200).json({
      success: true,
      message: `Request broadcast to ${vendorIds.length} vendor(s) in ${zone.name || 'the zone'}.` +
        (penaltyResult ? ` ₹${penaltyResult.penalty} penalty charged to the previous partner.` : ''),
      data: { bookingId: booking._id, vendorCount: vendorIds.length, expiresAt }
    });
  } catch (error) {
    console.error('[BroadcastToZone] Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to broadcast booking', error: error.message });
  }
};

// "17:30" (from <input type="time">) -> "5:30 PM". Anything already carrying AM/PM, or that is
// not a clock time at all, is returned untouched so it matches the format users' bookings use.
const to12Hour = (t) => {
  const str = String(t || '').trim();
  const m = str.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return str;
  let h = parseInt(m[1], 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m[2]} ${ampm}`;
};

// Statuses where the visit has not begun, so moving the date/time is still meaningful.
const ADMIN_RESCHEDULABLE_STATUSES = [
  'pending', 'awaiting_payment', 'searching', 'requested', 'pending_admin',
  'accepted', 'assigned', 'confirmed'
];

// Booking numbers of the OTHER active jobs of this booking's vendor that overlap the window.
const findVendorClashes = async (booking, newDate, win) => {
  const { resolveWindow, ACTIVE_STATUSES } = require('../../services/slotAvailabilityService');
  const others = await Booking.find({
    _id: { $ne: booking._id },
    vendorId: booking.vendorId,
    status: { $in: ACTIVE_STATUSES },
    scheduledDate: {
      $gte: new Date(newDate.getTime() - 48 * 3600 * 1000),
      $lte: new Date(newDate.getTime() + 48 * 3600 * 1000)
    }
  }).select('bookingNumber scheduledDate timeSlot scheduledTime').lean();
  return others
    .filter(o => {
      const w = resolveWindow(o.scheduledDate, o.timeSlot, o.scheduledTime);
      return win.start < w.end && w.start < win.end;
    })
    .map(o => o.bookingNumber);
};

/**
 * GET /admin/bookings/:id/reschedule-slots?date=YYYY-MM-DD
 * The same slot grid the customer picks from (admin's configured window + interval), for the
 * admin's reschedule dialog: past slots dropped, the slot this booking currently holds flagged,
 * and — when a vendor is assigned — slots where that vendor is already busy flagged.
 */
const getRescheduleSlots = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    const day = req.query.date ? new Date(req.query.date) : new Date(booking.scheduledDate);
    if (isNaN(day.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid date.' });
    }

    const Settings = require('../../models/Settings');
    const { generateSlots } = require('../../utils/slotUtils');
    const { resolveWindow } = require('../../services/slotAvailabilityService');
    const settings = await Settings.findOne({ type: 'global' }).lean();
    const allSlots = generateSlots(
      settings?.slotsStartTime || '09:00 AM',
      settings?.slotsEndTime || '09:00 PM',
      settings?.slotIntervalGap || 60
    );

    const sameDay = !!booking.scheduledDate
      && new Date(booking.scheduledDate).toDateString() === day.toDateString();
    const currentStartMs = sameDay
      ? resolveWindow(day, booking.timeSlot, booking.scheduledTime).start.getTime()
      : null;
    const now = Date.now();

    const slots = [];
    for (const slot of allSlots) {
      const win = resolveWindow(day, { start: slot.start, end: slot.end }, slot.start);
      const isCurrent = currentStartMs !== null && currentStartMs === win.start.getTime();
      // Past slots are dropped, but the slot the booking already holds stays visible.
      if (win.start.getTime() < now && !isCurrent) continue;
      const vendorBusy = booking.vendorId
        ? (await findVendorClashes(booking, day, win)).length > 0
        : false;
      slots.push({ ...slot, isCurrent, vendorBusy, isPast: win.start.getTime() < now });
    }

    return res.status(200).json({
      success: true,
      data: {
        slots,
        current: {
          date: booking.scheduledDate,
          scheduledTime: booking.scheduledTime,
          timeSlot: booking.timeSlot
        }
      }
    });
  } catch (error) {
    console.error('[AdminRescheduleSlots] Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load slots', error: error.message });
  }
};

/**
 * Admin changes a booking's date and time directly (no user/vendor approval step).
 * Body: { scheduledDate, timeSlot: { start, end }, reason?, force? }
 *
 * The vendor app unlocks "Start Journey" one hour before booking.scheduledDate + scheduledTime,
 * and computes that from the booking itself — so moving those two fields is what moves the unlock.
 * Both sides are told over socket (live refresh) and as a saved notification + push.
 */
const rescheduleByAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const { scheduledDate, scheduledTime, timeSlot, reason, force } = req.body;

    if (!scheduledDate || !timeSlot || !timeSlot.start) {
      return res.status(400).json({ success: false, message: 'New date and start time are required.' });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!ADMIN_RESCHEDULABLE_STATUSES.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `A booking that is "${booking.status}" can no longer be rescheduled.`
      });
    }
    // Multi-visit bookings keep the operative date on BookingVisit. `visitSummary` is response
    // data and is not persisted on Booking, so checking booking.visitSummary here never detected
    // them: the admin dialog updated Booking.scheduledDate while the vendor gate continued to
    // read tomorrow's unchanged current-visit date. Resolve the current visit explicitly and move
    // it together with the booking below.
    const { isMultiVisitBooking, getCurrentVisit } = require('../../services/visitLifecycleService');
    const currentVisit = isMultiVisitBooking(booking) ? await getCurrentVisit(booking) : null;

    const zoneScope = req.zoneScope;
    if (zoneScope && !zoneScope.isSuperAdmin) {
      if (!booking.zoneId || !zoneScope.zoneIds.includes(booking.zoneId.toString())) {
        return res.status(403).json({ success: false, message: 'This booking does not belong to your assigned zone.' });
      }
    }

    // Same shape the customer's own reschedule stores (booking-slot grid): timeSlot holds the raw
    // slot values (24h "15:30"), scheduledTime the human range ("3:30 PM - 4:00 PM"). Keeping the
    // two identical means every consumer (vendor Start Journey gate, reminders, slot-conflict
    // checks) reads an admin-moved booking exactly like a customer-moved one.
    const slotStart = String(timeSlot.start).trim();
    const slotEnd = timeSlot.end ? String(timeSlot.end).trim() : undefined;
    const start = to12Hour(slotStart);
    const end = slotEnd ? to12Hour(slotEnd) : undefined;
    const displayTime = (typeof scheduledTime === 'string' && scheduledTime.trim())
      ? scheduledTime.trim()
      : (end ? `${start} - ${end}` : start);
    const newDate = new Date(scheduledDate);
    if (isNaN(newDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid date.' });
    }
    if (booking.bookingKind === 'revisit') {
      const lastAllowedDay = new Date(booking.revisit?.expiresAt);
      lastAllowedDay.setHours(23, 59, 59, 999);
      if (Number.isNaN(lastAllowedDay.getTime()) || newDate > lastAllowedDay) {
        return res.status(400).json({ success: false, message: 'The revisit must stay inside its configured revisit window.' });
      }
    }

    const { resolveWindow } = require('../../services/slotAvailabilityService');
    const win = resolveWindow(newDate, { start: slotStart, end: slotEnd }, slotStart);
    if (win.start.getTime() < Date.now() - 60 * 1000) {
      return res.status(400).json({ success: false, message: 'The new date and time must be in the future.' });
    }

    // If a vendor already holds this job, make sure the new time doesn't collide with another
    // of their active jobs. The admin can still override with force:true.
    if (booking.vendorId && !force) {
      const clashes = await findVendorClashes(booking, newDate, win);
      if (clashes.length > 0) {
        return res.status(409).json({
          success: false,
          code: 'VENDOR_SLOT_CONFLICT',
          message: `The assigned vendor already has booking ${clashes.map(c => '#' + c).join(', ')} at that time. Pick another time, or confirm to override.`,
          conflicts: clashes
        });
      }
    }

    // Remember what it was, then apply.
    booking.adminReschedule = {
      at: new Date(),
      by: req.user.id,
      reason: reason || '',
      previousDate: currentVisit?.scheduledDate || booking.scheduledDate,
      previousTime: booking.scheduledTime,
      previousTimeSlot: booking.timeSlot ? { start: booking.timeSlot.start, end: booking.timeSlot.end } : undefined
    };
    booking.scheduledDate = newDate;
    booking.scheduledTime = displayTime;
    booking.timeSlot = { start: slotStart, end: slotEnd };
    booking.hasBeenRescheduled = true;
    booking.reminderSent = false; // vendor's "booking at X" reminder must fire for the NEW time
    // An older user-requested reschedule is superseded by the admin's decision.
    if (booking.rescheduleRequest && booking.rescheduleRequest.status === 'pending') {
      booking.rescheduleRequest.status = 'rejected';
    }

    await booking.save();

    if (currentVisit?._id) {
      const BookingVisit = require('../../models/BookingVisit');
      await BookingVisit.updateOne(
        { _id: currentVisit._id, bookingId: booking._id },
        { $set: { scheduledDate: newDate, visitReminderSent: false } }
      );
    }

    const prettyDate = newDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const prettyTime = displayTime;

    // Free/busy status of the vendor depends on the job's time.
    if (booking.vendorId) {
      try {
        const Vendor = require('../../models/Vendor');
        await Vendor.updateWorkStatus(booking.vendorId);
      } catch (e) {
        console.error('[AdminReschedule] updateWorkStatus failed:', e.message);
      }
    }

    // Offers still out with vendors carry the old time; re-send them with the new one.
    if (booking.status === 'searching') {
      try {
        const { getScheduler } = require('../../services/bookingScheduler');
        const scheduler = getScheduler();
        if (scheduler) scheduler.broadcastBookingSearch(booking._id).catch(() => {});
      } catch (e) { /* non-fatal */ }
    }

    const { createNotification } = require('../notificationControllers/notificationController');

    // Customer
    try {
      await createNotification({
        userId: booking.userId,
        type: 'booking_rescheduled',
        title: 'Booking Time Changed by Admin',
        message: `Admin has rescheduled your booking #${booking.bookingNumber} to ${prettyDate}, ${prettyTime}.${reason ? ` Reason: ${reason}` : ''}`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: { type: 'booking_rescheduled', bookingId: booking._id.toString(), link: `/user/booking/${booking._id}` }
      });
    } catch (e) { console.error('[AdminReschedule] user notification failed:', e.message); }

    // Vendor (and worker, if one is on the job)
    const crewMsg = `Admin has changed booking #${booking.bookingNumber} to ${prettyDate}, ${prettyTime}. Start Journey will unlock 1 hour before the new time.`;
    if (booking.vendorId) {
      try {
        await createNotification({
          vendorId: booking.vendorId,
          type: 'booking_rescheduled',
          title: 'Booking Time Changed by Admin',
          message: crewMsg,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: { type: 'booking_rescheduled', bookingId: booking._id.toString(), link: `/vendor/booking/${booking._id}` }
        });
      } catch (e) { console.error('[AdminReschedule] vendor notification failed:', e.message); }
    }
    if (booking.workerId) {
      try {
        await createNotification({
          workerId: booking.workerId,
          type: 'booking_rescheduled',
          title: 'Booking Time Changed by Admin',
          message: crewMsg,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: { type: 'booking_rescheduled', bookingId: booking._id.toString(), link: `/worker/booking/${booking._id}` }
        });
      } catch (e) { console.error('[AdminReschedule] worker notification failed:', e.message); }
    }

    // Live refresh for anyone with the booking open (their pages refetch on booking_updated)
    try {
      const io = req.app.get('io');
      if (io) {
        const payload = {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          status: booking.status,
          scheduledDate: newDate,
          scheduledTime: displayTime,
          timeSlot: { start: slotStart, end: slotEnd },
          rescheduledByAdmin: true,
          message: `Admin rescheduled booking #${booking.bookingNumber} to ${prettyDate}, ${prettyTime}.`
        };
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', payload);
        io.to(`booking_${booking._id.toString()}`).emit('booking_updated', payload);
        if (booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', payload);
        }
        if (booking.workerId) {
          io.to(`worker_${booking.workerId.toString()}`).emit('booking_updated', payload);
        }
      }
    } catch (socketErr) {
      console.error('[AdminReschedule] socket error:', socketErr.message);
    }

    return res.status(200).json({
      success: true,
      message: `Booking rescheduled to ${prettyDate}, ${prettyTime}. Customer${booking.vendorId ? ' and vendor have' : ' has'} been notified.`,
      data: booking
    });
  } catch (error) {
    console.error('[AdminReschedule] Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reschedule booking', error: error.message });
  }
};

/**
 * Assign vendor to booking (admin)
 */
const assignVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const { vendorId, penaltyAmount, penaltyReason } = req.body;

    if (!vendorId) {
      return res.status(400).json({
        success: false,
        message: 'Vendor ID is required'
      });
    }

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }


    // Keep revisits out of the normal lead-fee / penalty assignment path. This also protects
    // older admin screens that still call the generic assign endpoint.
    if (booking.bookingKind === 'revisit') {
      const { assignRevisitVendor } = require('./revisitController');
      return assignRevisitVendor(req, res);
    }

    const Vendor = require('../../models/Vendor');
    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Zone checks — this endpoint previously had none at all, so any admin could assign any
    // vendor to any booking. 1) the acting admin must own the booking's own zone (Super Admin
    // exempt). 2) the target vendor must actually serve that zone — no cross-zone assignment.
    const zoneScope = req.zoneScope;
    if (zoneScope && !zoneScope.isSuperAdmin) {
      if (!booking.zoneId || !zoneScope.zoneIds.includes(booking.zoneId.toString())) {
        return res.status(403).json({
          success: false,
          message: 'This booking does not belong to your assigned zone.'
        });
      }
    }

    const vendorZoneIds = new Set([
      ...(vendor.zoneId ? [vendor.zoneId.toString()] : []),
      ...((vendor.zoneIds || []).map(z => z.toString()))
    ]);
    if (vendorZoneIds.size > 0 && booking.zoneId && !vendorZoneIds.has(booking.zoneId.toString())) {
      return res.status(400).json({
        success: false,
        message: `${vendor.businessName || vendor.name} does not serve this booking's zone. Choose a vendor assigned to the same zone.`
      });
    }

    // Service scope — the same category + all-sub-categories rule auto-dispatch applies. Without
    // this an admin could assign a vendor who covers only part of the booked card, which is the
    // one thing the customer-facing matching is built to prevent.
    const { checkVendorEligibilityForBooking } = require('../../services/vendorMatchService');
    const eligibility = await checkVendorEligibilityForBooking(vendor._id, booking);
    if (!eligibility.eligible) {
      const vendorLabel = vendor.businessName || vendor.name;
      const message = eligibility.reason === 'category'
        ? `${vendorLabel} is not assigned the "${booking.serviceCategory}" category.`
        : `${vendorLabel} does not cover all services in this booking${
            eligibility.missingSubCategories?.length
              ? ` — missing: ${eligibility.missingSubCategories.join(', ')}`
              : ''
          }.`;
      return res.status(400).json({
        success: false,
        code: 'VENDOR_NOT_ELIGIBLE',
        message
      });
    }

    // ── Replacing a partner who already ACCEPTED this booking ──
    const prevVendorId = booking.vendorId;
    const replacingAccepted = !!(prevVendorId && booking.acceptedAt && String(prevVendorId) !== String(vendor._id));
    let penaltyResult = null;
    if (replacingAccepted) {
      const replaceError = checkAcceptedPartnerReplaceable(booking, penaltyAmount);
      if (replaceError) return res.status(400).json({ success: false, message: replaceError });
      penaltyResult = await detachAcceptedPartner(req, booking, { penaltyAmount, penaltyReason });
    }

    // Update booking details
    booking.vendorId = vendor._id;
    booking.status = 'requested'; // Set to requested, so vendor gets accept/decline popup
    booking.assignedByAdmin = true;
    booking.notifiedVendors = [vendor._id];
    booking.assignedAt = new Date();
    booking.adminAssignExpiresAt = new Date(Date.now() + 60 * 1000); // 1 minute expiry

    // Fee preview and the "has a worker?" check are independent reads — run them together.
    let requiredCredits = 0;
    let hasWorkers = true;
    {
      const { getRequiredCreditsForBooking } = require('../../services/bookingScheduler');
      // Category-aware, not a raw worker count — see workerMatchHelper.js.
      const { hasEligibleWorkerForBooking } = require('../../utils/workerMatchHelper');
      const [credits, workers] = await Promise.all([
        getRequiredCreditsForBooking(booking).catch((creditErr) => {
          console.error('[AssignVendor] Error calculating required credits:', creditErr);
          return 0;
        }),
        hasEligibleWorkerForBooking(vendor._id, booking).catch((workerCheckErr) => {
          console.error('[AssignVendor] Failed to check vendor worker count:', workerCheckErr);
          return true;
        })
      ]);
      requiredCredits = credits || 0;
      hasWorkers = workers;
    }
    booking.requiredCredits = requiredCredits;
    booking.deductionAmount = requiredCredits;

    // isSelfJob stays at its schema default (false) here otherwise, unlike acceptBooking's own
    // hasWorkers check — an admin-assigned booking never runs that check at all, so a vendor with
    // zero registered workers still had BookingDetails' "Assignment Details" card offer them a
    // meaningless "Assign Worker" choice (there is, and can only ever be, one option: themselves)
    // for the whole window between admin assigning it and the vendor tapping Accept. A vendor
    // with no workers can only ever do the job themselves, so this is a correctness fix, not just
    // a UI nicety — pre-committing it here means the vendor never sees a choice that was never
    // real to begin with.
    // A vendor with no eligible workers can only ever do the job themselves.
    if (!hasWorkers) {
      booking.isSelfJob = true;
    }

    await booking.save();

    // Create BookingRequest for vendor
    const BookingRequest = require('../../models/BookingRequest');
    await BookingRequest.deleteMany({ bookingId: booking._id }); // Clear old requests
    await BookingRequest.create({
      bookingId: booking._id,
      vendorId: vendor._id,
      status: 'PENDING',
      wave: 1,
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + 60 * 1000) // 1 minute
    });

    // Admin gets the answer now; the popup / push to the vendor continue in the background.
    res.status(200).json({
      success: true,
      message: 'Vendor assigned successfully. They have 1 minute to respond.' +
        (penaltyResult ? ` ₹${penaltyResult.penalty} penalty charged to the previous partner.` : ''),
      data: booking,
      penaltyApplied: penaltyResult ? { amount: penaltyResult.penalty, fromWallet: penaltyResult.fromWallet, addedToDues: penaltyResult.shortfall } : null
    });

    // Trigger socket notifications for vendor and user
    try {
      const io = req.app.get('io');
      if (io) {
        const User = require('../../models/User');
        const { sanitizeCustomerNameForVendor } = require('../../utils/customerPrivacy');
        const user = await User.findById(booking.userId).select('name phone').lean();

        // Emit new booking request popup to vendor
        io.to(`vendor_${vendor._id.toString()}`).emit('new_booking_request', {
          bookingId: booking._id,
          serviceName: booking.serviceName,
          customerName: sanitizeCustomerNameForVendor(user?.name),
          // Deliberately not sending the customer's phone here — this is the pre-accept alert
          // popup; see BookingAlertModal.jsx's own comment for why it must stay hidden until the
          // vendor actually accepts the job (getBookingById's phoneRevealedStatuses).
          scheduledDate: booking.scheduledDate,
          scheduledTime: booking.scheduledTime,
          price: booking.finalAmount,
          vendorEarnings: booking.vendorShare || 0,
          requiredCredits: requiredCredits,
          deductionAmount: requiredCredits,
          // This is only an offer; the vendor gets the precise location after accepting.
          address: 'Accept the booking to view the location',
          distance: 0,
          serviceCategory: booking.serviceCategory,
          brandName: booking.brandName,
          brandIcon: booking.brandIcon,
          categoryIcon: booking.categoryIcon,
          // Full list of everything booked together, same as the auto-dispatch pop-up.
          bookedItems: booking.bookedItems || [],
          createdAt: new Date(), // Use current time for admin-assigned
          expiresAt: new Date(Date.now() + 60 * 1000).toISOString(), // 1 minute
          status: booking.status,
          serviceType: booking.serviceType || 'service',
          assignedByAdmin: true,
          playSound: true,
          message: `Admin has manually assigned a booking request to you!`
        });

        // Emit status update to user
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: 'requested'
        });
      }
    } catch (socketErr) {
      console.error('[AdminAssignVendor] Socket notification error:', socketErr);
    }

    // Trigger FCM push notification to vendor
    try {
      const { sendNotificationToVendor } = require('../../services/firebaseAdmin');
      if (vendor.fcmToken) {
        await sendNotificationToVendor(vendor._id.toString(), {
          title: '🎉 New Job Assigned by Admin!',
          body: `Admin has assigned you booking #${booking.bookingNumber}. Please respond within 1 minute.`,
          bookingId: booking._id.toString()
        });
      }
    } catch (fcmErr) {
      console.error('[AdminAssignVendor] FCM notification error:', fcmErr);
    }

    // Schedule auto-revert after 1 minute if vendor doesn't accept
    setTimeout(async () => {
      try {
        const freshBooking = await Booking.findById(booking._id);
        // Only revert if THIS vendor is still the one holding the offer — admin may have since
        // re-assigned someone else, whose own 1-minute window must not be cut short by this timer.
        if (freshBooking && freshBooking.status === 'requested' && !freshBooking.acceptedAt && String(freshBooking.vendorId) === String(vendor._id)) {
          console.log(`[AdminAssign] Timer expired for booking ${freshBooking.bookingNumber}. Reverting to pending_admin.`);
          freshBooking.vendorId = null;
          freshBooking.status = 'pending_admin';
          freshBooking.assignedByAdmin = false;
          freshBooking.isSelfJob = false;
          freshBooking.adminAssignExpiresAt = null;
          freshBooking.cancellationReason = `Vendor ${vendor.businessName || vendor.name} did not respond to admin assignment within 1 minute.`;
          await freshBooking.save();

          // Expire the BookingRequest
          await BookingRequest.updateMany(
            { bookingId: booking._id, vendorId: vendor._id, status: 'PENDING' },
            { status: 'EXPIRED', respondedAt: new Date() }
          );

          const io = req.app.get('io');
          if (io) {
            // Notify admin
            io.to('all_admins').emit('admin_booking_requested', {
              bookingId: booking._id.toString(),
              bookingNumber: freshBooking.bookingNumber,
              status: 'pending_admin',
              message: `Vendor ${vendor.businessName || vendor.name} did not respond. Please reassign.`
            });
            io.to(`booking_${booking._id.toString()}`).emit('booking_updated', {
              bookingId: booking._id.toString(),
              status: 'pending_admin'
            });
            // Remove popup from vendor
            io.to(`vendor_${vendor._id.toString()}`).emit('booking_taken', {
              bookingId: booking._id.toString(),
              message: 'Admin assignment expired. You did not respond in time.'
            });
          }
        }
      } catch (err) {
        console.error('[AdminAssign] Timer revert error:', err);
      }
    }, 60 * 1000); // 1 minute

  } catch (error) {
    console.error('Assign vendor error:', error);
    if (res.headersSent) return;
    res.status(500).json({
      success: false,
      message: 'Failed to assign vendor. Please try again.'
    });
  }
};

const approveCancelBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.cancelRequestStatus !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending cancellation request for this booking' });
    }

    const isPaid = ['success', 'completed', 'paid', 'partially_paid'].includes(booking.paymentStatus?.toLowerCase());
    if (isPaid) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        
        const refundAmount = booking.paymentStatus?.toLowerCase() === 'partially_paid' ? (booking.codAdvanceAmount || 0) : booking.finalAmount;

        const existingTxn = await Transaction.findOne({
          userId: booking.userId,
          bookingId: booking._id,
          type: 'refund'
        });

        if (existingTxn) {
          booking.paymentStatus = 'refunded';
          console.log(`[AdminApproveCancel] User refund already processed for booking #${booking.bookingNumber}`);
        } else if (refundAmount > 0) {
          const userDoc = await User.findById(booking.userId);
          if (userDoc) {
            const balanceBefore = userDoc.wallet.balance || 0;
            userDoc.wallet.balance = balanceBefore + refundAmount;
            await userDoc.save();

            // Create refund transaction
            await Transaction.create({
              userId: booking.userId,
              type: 'refund',
              amount: refundAmount,
              status: 'completed',
              paymentMethod: 'system',
              description: `Refund of ₹${refundAmount} for cancelled booking #${booking.bookingNumber} (${booking.serviceName || 'Service'})`,
              bookingId: booking._id,
              referenceType: 'cancellation_refund',
              balanceBefore: balanceBefore,
              balanceAfter: userDoc.wallet.balance
            });
            
            booking.paymentStatus = 'refunded';
            booking.penalty = 0;
            console.log(`[AdminApproveCancel] Refunded ₹${refundAmount} to user ${booking.userId} wallet. Balance: ${balanceBefore} → ${userDoc.wallet.balance}`);
          }
        }
      } catch (refundErr) {
        console.error('[AdminApproveCancel] Error refunding upfront payment to wallet:', refundErr);
      }
    }

    // Process actual cancellation
    booking.status = 'cancelled';
    booking.cancelledAt = new Date();
    booking.cancellationReason = `Approved Request: ${booking.cancelRequestReason}`;
    booking.cancelledBy = `admin (via ${booking.cancelRequestedBy} request)`;
    booking.cancelRequestStatus = 'approved';

    // Refund vendor acceptance fee (lead fee) on cancellation approval
    try {
      const { refundVendorLeadFee } = require('./vendorBookingController');
      await refundVendorLeadFee(booking._id);
    } catch (refundErr) {
      console.error('[AdminApproveCancel] Error refunding vendor lead fee:', refundErr);
    }

    await booking.save();

    // Release the promo's reserved usage slot now that the cancellation is actually finalized.
    if (booking.promoApplied && booking.promoCodeId) {
      try {
        const { releasePromoUsage } = require('../../utils/promoValidator');
        await releasePromoUsage(booking.promoCodeId);
      } catch (promoReleaseErr) {
        console.error('[AdminApproveCancel] Error releasing promo usage:', promoReleaseErr);
      }
    }

    if (booking.voucherApplied && booking.voucherId) {
      try {
        const { releaseVoucherUsage } = require('../../utils/voucherValidator');
        await releaseVoucherUsage(booking.voucherId, booking.userId);
      } catch (voucherReleaseErr) {
        console.error('[AdminApproveCancel] Error releasing voucher usage:', voucherReleaseErr);
      }
    }

    console.log(`[AdminCancel] Cancellation approved for booking ${booking.bookingNumber}`);

    // If vendor was assigned, notify vendor that it's cancelled and free up their availability!
    if (booking.vendorId) {
      const Vendor = require('../../models/Vendor');
      await Vendor.findByIdAndUpdate(booking.vendorId, {
        $set: {
          availabilityStatus: 'ONLINE',
          availability: 'AVAILABLE',
          reservedFrom: null,
          reservedBookingId: null
        }
      });
      try {
        const io = req.app.get('io');
        if (io) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_cancelled', {
            bookingId: booking._id.toString(),
            bookingNumber: booking.bookingNumber,
            message: 'Booking cancellation request has been approved by admin.'
          });
        }
      } catch (err) {
        // Socket delivery is best-effort; the cancellation itself already succeeded.
        console.error('Failed to emit booking_cancelled to vendor:', err);
      }
    }

    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_cancelled', {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber
        });
      }
    } catch (err) {
      // Socket delivery is best-effort; the cancellation itself already succeeded.
      console.error('Failed to emit booking_cancelled to user:', err);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request approved and booking cancelled successfully',
      data: booking
    });
  } catch (error) {
    console.error('Approve cancel error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve cancellation request' });
  }
};

const rejectCancelBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.cancelRequestStatus !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending cancellation request for this booking' });
    }

    booking.cancelRequestStatus = 'rejected';
    await booking.save();

    console.log(`[AdminCancel] Cancellation request rejected for booking ${booking.bookingNumber}`);

    try {
      const io = req.app.get('io');
      if (io) {
        if (booking.cancelRequestedBy === 'vendor' && booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            message: 'Your cancellation request was rejected by admin.'
          });
        } else {
          io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            message: 'Your cancellation request was rejected by admin.'
          });
        }
      }
    } catch (err) {
      // Socket delivery is best-effort; the rejection itself already succeeded.
      console.error('Failed to emit cancellation-rejected notification:', err);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request rejected successfully',
      data: booking
    });
  } catch (error) {
    console.error('Reject cancel error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject cancellation request' });
  }
};

/**
 * Save the customer-facing work duration and team size for a completed painting booking.
 */
const updatePaintingWorkPlan = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0]?.msg || 'Valid painting work plan details are required',
        errors: errors.array()
      });
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.status !== BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({
        success: false,
        message: 'Painting work details can only be added after the booking is completed'
      });
    }

    const PaintingConsultation = require('../../models/PaintingConsultation');
    const isPaintingBooking = /paint/i.test(String(booking.serviceCategory || ''))
      || Boolean(await PaintingConsultation.exists({ bookingId: booking._id }));
    if (!isPaintingBooking) {
      return res.status(400).json({ success: false, message: 'This is not a painting booking' });
    }

    const estimatedWorkDays = Number(req.body.estimatedWorkDays);
    const numberOfPainters = Number(req.body.numberOfPainters);
    booking.paintingWorkPlan = {
      estimatedWorkDays,
      numberOfPainters,
      updatedAt: new Date(),
      updatedBy: req.user.id
    };
    await booking.save();

    const payload = {
      bookingId: booking._id.toString(),
      data: { paintingWorkPlan: booking.paintingWorkPlan },
      message: `Painting work plan updated: ${estimatedWorkDays} day${estimatedWorkDays === 1 ? '' : 's'}, ${numberOfPainters} painter${numberOfPainters === 1 ? '' : 's'}`
    };
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', payload);
        io.to(`booking_${booking._id.toString()}`).emit('booking_updated', payload);
      }
    } catch (socketError) {
      console.error('Failed to emit painting work plan update:', socketError);
    }

    return res.status(200).json({
      success: true,
      message: 'Painting work plan saved successfully',
      data: booking.paintingWorkPlan
    });
  } catch (error) {
    console.error('Update painting work plan error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save painting work plan' });
  }
};

module.exports = {
  getAllBookings,
  getManagementOverview,
  getBookingById,
  cancelBooking,
  getBookingAnalytics,
  assignVendor,
  broadcastToZone,
  rescheduleByAdmin,
  getRescheduleSlots,
  approveCancelBooking,
  rejectCancelBooking,
  updatePaintingWorkPlan
};

