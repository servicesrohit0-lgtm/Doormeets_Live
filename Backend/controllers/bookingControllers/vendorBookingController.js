const mongoose = require('mongoose');
const Booking = require('../../models/Booking');
const Worker = require('../../models/Worker');
const { validationResult } = require('express-validator');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../../utils/constants');
const { createNotification } = require('../notificationControllers/notificationController');
const { sendNotificationToUser, sendNotificationToVendor, sendNotificationToWorker } = require('../../services/firebaseAdmin');
const { calculateTotalAcceptanceFee, calculateTotalPackagePayout, calculateVariantAcceptanceFee, calculateAcceptanceFeeForBookedVariants } = require('../../utils/acceptanceFeeHelper');

/**
 * Get vendor bookings with filters
 */
// Columns returned for each row of the vendor booking list (shared by the paginated query and the
// open-offer top-up below).
const BOOKING_LIST_FIELDS = {
          _id: 1,
          bookingNumber: 1,
          status: 1,
          paymentMethod: 1,
          finalAmount: 1,
          vendorEarnings: 1,
          scheduledDate: 1,
          scheduledTime: 1,
          serviceName: 1,
          serviceCategory: 1,
          categoryIcon: 1,
          isSelfJob: 1,
          createdAt: 1,
          userId: 1,
          workerId: 1,
          serviceId: 1,
          acceptedAt: 1,
          assignedAt: 1,
          brandName: 1,
          brandIcon: 1,
          brandId: 1,
          expiresAt: 1,
          vendorId: 1,
          notifiedVendors: 1,
          potentialVendors: 1,
          // Only needed to compute requiredCredits for open offers below — see the mapping
          // right after this query.
          bookedItems: 1,
          dynamicFields: 1,
          zoneId: 1,
          cityId: 1,
          categoryId: 1
        };

const getVendorBookings = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { status, q, page = 1, limit = 20 } = req.query;

    // ── Get vendor categories from req.user (set in auth middleware) ──
    let vendorCategories = req.user.categories || req.user.service || [];
    if (!vendorCategories.length) {
      const Vendor = require('../../models/Vendor');
      const v = await Vendor.findById(vendorId, 'service').lean();
      vendorCategories = v?.service || [];
    }

    const vId = new mongoose.Types.ObjectId(vendorId);

    // ── Build Base Query ──
    let query;
    if (req.userRole === 'WORKER' || req.user?.role === 'WORKER') {
      query = { workerId: new mongoose.Types.ObjectId(vendorId) };
    } else {
      query = {
        vendorId: vId,
        status: { $ne: BOOKING_STATUS.AWAITING_PAYMENT }
      };
    }

    // ── Apply Status Group Filters ──
    if (status && status !== 'all') {
      const ACTIVE_STATUSES = [
        BOOKING_STATUS.ACCEPTED,
        BOOKING_STATUS.ASSIGNED,
        BOOKING_STATUS.CONFIRMED,
        BOOKING_STATUS.JOURNEY_STARTED,
        BOOKING_STATUS.VISITED,
        BOOKING_STATUS.IN_PROGRESS,
        BOOKING_STATUS.WORK_DONE,
        'started', 'reached', 'on_the_way' // Supporting minor variants if they exist
      ];
      const DONE_STATUSES = [
        BOOKING_STATUS.COMPLETED,
        'worker_paid', 'settlement_pending', 'paid', 'closed'
      ];
      // Image-based (consultant) job: once the consultant has sent the final bill the vendor's
      // part is finished, so it moves from In Progress to Completed (the booking itself closes
      // later, when the customer pays or skips).
      const BILL_SENT = { 'consultantRecommendation.submittedAt': { $ne: null } };
      if (status === 'in_progress') {
        query.status = { $in: ACTIVE_STATUSES };
        query['consultantRecommendation.submittedAt'] = null;
      } else if (status === 'completed') {
        delete query.status;
        query.$or = [
          { status: { $in: DONE_STATUSES } },
          { status: { $in: ACTIVE_STATUSES }, ...BILL_SENT }
        ];
      } else if (status === 'assigned') {
        query.status = { $in: [BOOKING_STATUS.ASSIGNED, 'worker_accepted'] };
      } else {
        query.status = status;
      }
    }

    // ── Include OPEN OFFERS: broadcast requests sent to this vendor but not yet claimed ──
    //
    // A booking being offered to vendors sits at status 'searching'/'requested' with
    // vendorId: null — it is not assigned to anyone until someone taps Accept. The base query
    // above matches on vendorId, so those offers were invisible to this endpoint entirely.
    //
    // That made the vendor app's polling safety net useless: GlobalBookingAlert polls this
    // endpoint every 5s specifically to recover requests whose socket event was missed (page
    // load, brief reconnect, backgrounded tab), and it already handles unassigned rows — but
    // the server never sent any. The request pop-up therefore only ever worked if the socket
    // event landed live, and a vendor who was disconnected for even a moment never saw the job.
    //
    // Only applied to the unfiltered list: the in_progress/completed/assigned tabs keep their
    // exact previous behaviour.
    const includeOpenOffers = !status || status === 'all';
    const isWorker = req.userRole === 'WORKER' || req.user?.role === 'WORKER';

    let openOfferClause = null;
    if (includeOpenOffers && !isWorker) {
      openOfferClause = {
        vendorId: null,
        status: { $in: [BOOKING_STATUS.SEARCHING, BOOKING_STATUS.REQUESTED] },
        $or: [
          { notifiedVendors: vId },
          { 'potentialVendors.vendorId': vId }
        ]
      };
      query = { $or: [query, openOfferClause] };
    }

    // ── Apply Search Filter (Simple regex on serviceName or bookingNumber) ──
    if (q) {
      query.$and = [
        {
          $or: [
            { serviceName: { $regex: q, $options: 'i' } },
            { bookingNumber: { $regex: q, $options: 'i' } }
          ]
        }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // ── Run parallel find and count queries (highly optimized) ──
    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .select(BOOKING_LIST_FIELDS)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Booking.countDocuments(query)
    ]);

    // Open offers must never depend on pagination. The list is newest-first and capped, so an
    // OLD booking that was just (re)broadcast — e.g. an admin zone broadcast of a booking made
    // earlier — sorted behind this vendor's 20 most recent bookings and fell off the page. The
    // vendor app's 5s poll then saw it missing and pruned the pop-up the socket had just shown,
    // so it flashed for 2-3 seconds and vanished. Always include every live offer.
    if (openOfferClause) {
      const have = new Set(bookings.map(b => String(b._id)));
      const offers = await Booking.find(openOfferClause)
        .select(BOOKING_LIST_FIELDS)
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      const missing = offers.filter(o => !have.has(String(o._id)));
      if (missing.length > 0) bookings.unshift(...missing);
    }

    // ── Populate only required fields ──
    await Booking.populate(bookings, [
      { path: 'userId', select: 'name', options: { lean: true } },
      { path: 'workerId', select: 'name phone', options: { lean: true } }
    ]);

    // Open offers (unassigned, still searching/requested) are what GlobalBookingAlert.jsx's
    // polling fallback turns into the same request pop-up the socket push shows — so it needs
    // the same requiredCredits + location shape notifyVendors sends over the socket, or the
    // pop-up renders with "Address N/A" and no credit info depending on which path happened to
    // deliver it first. Scoped to just these rows since the credit computation isn't free and
    // every other tab (in-progress/completed/assigned) has no use for it.
    const openOffers = bookings.filter(b =>
      (!b.vendorId || (b.assignedByAdmin && String(b.vendorId?._id || b.vendorId) === String(vendorId)) || (b.status === BOOKING_STATUS.REQUESTED && String(b.vendorId?._id || b.vendorId) === String(vendorId))) &&
      [BOOKING_STATUS.SEARCHING, BOOKING_STATUS.REQUESTED].includes(b.status)
    );
    if (openOffers.length > 0) {
      const { getRequiredCreditsForBooking } = require('../../services/bookingScheduler');
      await Promise.all(openOffers.map(async (b) => {
        const credits = b.requiredCredits > 0 ? b.requiredCredits : await getRequiredCreditsForBooking(b);
        b.requiredCredits = credits;
        b.deductionAmount = credits;
        b.location = {
          address: 'Accept the booking to view the location',
          distance: null
        };
      }));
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
    console.error('Get vendor bookings error:', error);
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
    const vendorId = req.user.id;
    const { id } = req.params;

    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';

    let query = { _id: id };
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.$or = [
        { vendorId },
        { vendorId: null, status: { $in: ['requested', 'searching', 'bidding', 'pending_admin'] } }
      ];
    }

    // Run Booking find (with populate) and Bid check in parallel
    const Bid = require('../../models/Bid');
    const [booking, existingBid] = await Promise.all([
      Booking.findOne(query)
        .populate('userId', 'name phone email profilePhoto')
        .populate('vendorId', 'name businessName phone email gstin paymentQrCode')
        .populate('serviceId', 'title description iconUrl images serviceType')
        .populate('categoryId', 'title slug')
        .populate('workerId', 'name phone rating totalJobs completedJobs')
        .populate({ path: 'visits', options: { sort: { visitNumber: 1 } } }),
      Bid.findOne({ bookingId: id, vendorId })
    ]);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const bookingData = booking.toObject();
    // An assignment is only an offer until the vendor accepts it. Keep the customer's
    // precise address and coordinates out of the vendor/worker response until then.
    // The map consumes this same endpoint, so this also protects direct map URLs.
    const awaitingVendorAcceptance = !booking.acceptedAt &&
      ['requested', 'searching', 'pending_admin', 'bidding'].includes(String(booking.status || '').toLowerCase());
    if (awaitingVendorAcceptance && !req.adminBookingOverride) {
      bookingData.address = undefined;
    }
    const callPrivacySettings = await require('../../models/Settings').findOne({ type: 'global' })
      .select('numberMaskingEnabled')
      .lean();
    // Hide both parties' real numbers after the booking is completed, even when number masking is off.
    const phoneRevealedStatuses = ['journey_started', 'visited', 'in_progress', 'work_done', 'work_done_submitted', 'awaiting_next_visit', 'final_settlement'];
    const canSeePhone = req.adminBookingOverride || (!callPrivacySettings?.numberMaskingEnabled && (
      phoneRevealedStatuses.includes(booking.status) &&
      (isWorkerRole || (booking.vendorId && booking.vendorId._id.toString() === vendorId.toString()))
    ));

    if (!canSeePhone) {
      if (bookingData.userId) {
        bookingData.userId.phone = undefined;
        bookingData.userId.email = undefined;
      }
      if (bookingData.workerId) {
        bookingData.workerId.phone = undefined;
      }
    }

    // Calculate required credits if booking is in pending/searching status
    let requiredCredits = 0;
    if (booking.status === 'searching' || booking.status === 'requested') {
      try {
        const PricingConfig = require('../../models/PricingConfig');
        const Category = require('../../models/Category');
        const serviceIdStr = booking.serviceId?._id ? booking.serviceId._id.toString() : (booking.serviceId ? booking.serviceId.toString() : '');
        if (serviceIdStr) {
          const pricings = await PricingConfig.find({ serviceId: serviceIdStr });
          let pricing = null;
          // Zone/variant-aware selection, shared with the payout engine and the vendor
          // pop-up so the fee quoted, charged and paid can never disagree.
          const { resolvePricingRow } = require('../../utils/pricingResolver');
          pricing = resolvePricingRow(pricings, booking);
          // Summed across every booked item — must match what acceptBooking actually charges.
          let acceptanceFee = 0;
          try {
            const Service = require('../../models/Service');
            const serviceDoc = await Service.findById(booking.serviceId).select('serviceType packages serviceGroups variants').lean();
            acceptanceFee = calculateTotalAcceptanceFee(serviceDoc, booking.bookedItems);

            // A booking can also bundle several free-form "variant" add-ons picked together
            // instead of fixed packages — each has its own vendorAcceptanceFee on a per-variant
            // PricingConfig row, so it must be summed too rather than falling through to a
            // single arbitrary record below.
            if (acceptanceFee === 0) {
              acceptanceFee = calculateVariantAcceptanceFee(serviceDoc, booking.dynamicFields, pricings, {
                zoneId: booking.zoneId,
                cityId: booking.cityId,
                brandId: booking.brandId
              });
            }

            // Several SEPARATE bookedItems, each its own variant-based service line (e.g. two
            // different services booked together) — sum each distinct variant's own fee once,
            // rather than falling through to a single arbitrary PricingConfig record below.
            if (acceptanceFee === 0) {
              acceptanceFee = calculateAcceptanceFeeForBookedVariants(booking, pricings, { zoneId: booking.zoneId });
            }
          } catch (err) {
            console.error('[getBookingById] Error checking sub-package acceptance fee:', err);
          }

          if (acceptanceFee === 0) {
            acceptanceFee = (pricing && pricing.vendorAcceptanceFee) ? Number(pricing.vendorAcceptanceFee) : 0;
          }
          // In Credits, at the admin-configurable ₹-per-Credit rate — matches exactly what
          // acceptBooking deducts from the vendor's wallet.
          if (acceptanceFee > 0) {
            const { rupeesToCredits } = require('../../utils/walletCreditHelper');
            requiredCredits = await rupeesToCredits(acceptanceFee);
          }
        }
      } catch (priceErr) {
        console.error('[getBookingById] Error calculating required credits:', priceErr);
      }
    }

    const { attachVisitContextToBooking } = require('../../services/visitLifecycleService');
    await attachVisitContextToBooking(bookingData);

    // Make the unlock decision from the server's canonical schedule. The vendor page used to
    // rebuild this timestamp in the browser; after an admin reschedule a stale cached date or a
    // client timezone mismatch could keep Start Journey locked even though the new slot was less
    // than an hour away. Returning the decision and timestamp also makes a live/admin refresh
    // deterministic across devices.
    const { getJourneyStartGate } = require('../../utils/journeyStartHelper');
    const { journeyStartAllowed, journeyStartAllowedAt } = getJourneyStartGate(bookingData);

    // MINUTE_BASED jobs show the live service timer; serverNow lets the client render the clock
    // against the server's time, not its own (possibly wrong) device clock.
    const isMinuteBased = await require('../../services/minuteTimerService').isMinuteBooking(booking);

    res.status(200).json({
      success: true,
      data: {
        ...bookingData,
        isMinuteBased,
        serverNow: Date.now(),
        journeyStartAllowed,
        journeyStartAllowedAt,
        hasSubmittedBid: !!existingBid,
        myBid: existingBid,
        // isSelfJob is the canonical assignment flag. assignedAt is retained as a fallback for
        // older rows created before that flag existed, but must never overwrite a true flag.
        isSelfJob: !!(bookingData.isSelfJob || (bookingData.assignedAt && !bookingData.workerId)),
        requiredCredits: requiredCredits,
        deductionAmount: requiredCredits // fallback
      }
    });
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking. Please try again.'
    });
  }
};

// Delegates to the single implementation in slotAvailabilityService — see the note there on
// why "Now" / "45 mins" must not be coerced into clock times. Callers here want only the start.
function parseScheduledStartTime(scheduledDate, timeStr) {
  const { resolveWindow } = require('../../services/slotAvailabilityService');
  return resolveWindow(scheduledDate, { start: timeStr }, timeStr).start;
}

// Revisits are free for the customer and never carry a lead/acceptance charge. They still use
// the normal job lifecycle after acceptance, but claiming one must bypass the standard pricing
// and wallet deductions or the original service's lead fee would be charged a second time.
const acceptRevisitBooking = async (req, res, booking, vendorId) => {
  if (!booking.revisit?.vendorResponseRequired) {
    return res.status(400).json({ success: false, message: 'This revisit is already assigned and does not require a response.' });
  }
  if (String(booking.vendorId || '') !== String(vendorId)) {
    return res.status(403).json({ success: false, message: 'This revisit is assigned to another vendor.' });
  }
  if (booking.status !== BOOKING_STATUS.REQUESTED) {
    return res.status(409).json({ success: false, code: 'BOOKING_ALREADY_TAKEN', message: 'This revisit is no longer awaiting your response.' });
  }

  const { hasEligibleWorkerForBooking } = require('../../utils/workerMatchHelper');
  const hasWorkers = await hasEligibleWorkerForBooking(vendorId, booking).catch(() => true);
  const claimed = await Booking.findOneAndUpdate(
    { _id: booking._id, vendorId, status: BOOKING_STATUS.REQUESTED },
    {
      $set: {
        status: BOOKING_STATUS.ACCEPTED,
        acceptedAt: new Date(),
        adminAssignExpiresAt: null,
        isSelfJob: !hasWorkers,
        vendorShare: Math.max(0, Number(booking.revisit?.vendorPayout) || 0)
      }
    },
    { new: true }
  );
  if (!claimed) return res.status(409).json({ success: false, message: 'This revisit was already updated.' });

  const BookingRequest = require('../../models/BookingRequest');
  await BookingRequest.updateMany(
    { bookingId: booking._id, vendorId, status: { $in: ['PENDING', 'VIEWED'] } },
    { status: 'ACCEPTED', respondedAt: new Date() }
  );
  try {
    const { createNotification } = require('../notificationControllers/notificationController');
    await createNotification({
      userId: claimed.userId,
      type: 'booking_accepted',
      title: 'Revisit Accepted',
      message: `Your revisit #${claimed.bookingNumber} has been accepted.`,
      relatedId: claimed._id,
      relatedType: 'booking',
      pushData: { type: 'booking_accepted', bookingId: String(claimed._id), link: `/user/booking/${claimed._id}` }
    });
  } catch (error) {
    console.error('[Revisit] Acceptance notification failed:', error);
  }
  const io = req.app.get('io');
  if (io) io.to(`user_${claimed.userId}`).emit('booking_updated', { bookingId: claimed._id, status: claimed.status, bookingKind: 'revisit' });
  return res.status(200).json({ success: true, message: 'Revisit accepted successfully.', data: claimed });
};

/**
 * Accept booking
 */
const acceptBooking = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const bookingCheck = await Booking.findById(id);
    if (!bookingCheck) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (bookingCheck.bookingKind === 'revisit') {
      return acceptRevisitBooking(req, res, bookingCheck, vendorId);
    }

    // BUG-031 fix: wallet.isBlocked (set when a vendor's cash exposure exceeds their cash limit —
    // see enforceVendorCashLimit in commissionService.js) was being set in several places but was
    // never actually checked anywhere in the booking-acceptance flow, so a blocked vendor could
    // freely accept further cash-payment jobs and grow their exposure even more. Only cash-risk
    // payment methods are gated — an already-paid-online booking adds no collection risk, so a
    // blocked vendor can still accept those and keep working while settling their dues. Same
    // cash-method list already used elsewhere to classify "cash risk" (see commissionService.js).
    const CASH_RISK_METHODS = ['cash', 'pay_at_home', 'cash collected', 'hand_to_hand'];
    if (req.user?.wallet?.isBlocked && CASH_RISK_METHODS.includes((bookingCheck.paymentMethod || '').toLowerCase())) {
      return res.status(403).json({
        success: false,
        message: `Your cash collection is currently blocked (${req.user.wallet.blockReason || 'cash limit exceeded'}). Please settle your dues to resume accepting cash-payment jobs.`
      });
    }

    // ── Handle Bidding/Multi-Quote Flow ──
    if (bookingCheck.isBidding && bookingCheck.status === BOOKING_STATUS.BIDDING) {
      // Check if already bid
      const Bid = require('../../models/Bid');
      const existingBid = await Bid.findOne({ bookingId: id, vendorId });
      if (existingBid) {
        return res.status(400).json({ success: false, message: 'You have already submitted your response for this job.' });
      }

      // Create Bid (use finalAmount as default price for services)
      const bid = await Bid.create({
        bookingId: id,
        vendorId,
        price: bookingCheck.finalAmount || 0,
        status: 'pending'
      });

      // Update BookingRequest for this vendor
      const BookingRequest = require('../../models/BookingRequest');
      await BookingRequest.findOneAndUpdate(
        { bookingId: id, vendorId },
        { status: 'ACCEPTED', respondedAt: new Date() } // Mark as accepted but don't close booking
      );

      // Notify User via Socket
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${bookingCheck.userId.toString()}`).emit('new_bid_received', {
          bookingId: id,
          bidId: bid._id,
          price: bid.price,
          vendor: {
            id: vendorId,
            name: req.user.name,
            businessName: req.user.businessName,
            rating: req.user.rating || 4.8
          }
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Your response has been sent to the customer. Please wait for their selection.',
        data: bid
      });
    }

    // ── Original Direct Acceptance Flow (For non-bidding or already assigned) ──
    // Excludes this booking's own group siblings (same bookingGroupId) — a multi-category
    // checkout (e.g. Electrician + Carpenter booked together) creates one independent booking
    // per category, and a vendor covering more than one of those categories must be able to
    // accept each sibling on its own. Without this exclusion, accepting the first sibling as a
    // self-job made the vendor's own "active self-job, no free worker" guard immediately block
    // them from accepting the second — the self-job restriction is meant to stop a solo vendor
    // double-booking themselves across unrelated jobs, not to block them from the very same
    // customer's order they're already committed to.
    const activeSelfJob = await Booking.findOne({
      vendorId: vendorId,
      isSelfJob: true,
      status: { $in: ['accepted', 'assigned', 'journey_started', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed'] },
      'consultantRecommendation.submittedAt': null,
      ...(bookingCheck.bookingGroupId ? { bookingGroupId: { $ne: bookingCheck.bookingGroupId } } : {})
    });

    // The self-job restriction only protects against double-booking the SAME time. If the vendor is free
    // for this booking's own slot (their other job is at a different time, with the admin's booking
    // buffer around it), accepting is fine. Instant bookings have no clock slot, so they keep the old rule.
    let freeForThisSlot = false;
    if (activeSelfJob && bookingCheck.bookingType !== 'instant' && bookingCheck.scheduledDate && bookingCheck.timeSlot && bookingCheck.timeSlot.start) {
      try {
        const { getFreeVendorsForSlot } = require('../../services/slotAvailabilityService');
        const free = await getFreeVendorsForSlot([String(vendorId)], bookingCheck.scheduledDate, bookingCheck.timeSlot, bookingCheck.scheduledTime);
        freeForThisSlot = free.length > 0;
      } catch (slotErr) {
        console.error('[AcceptBooking] Slot check failed, using the strict rule:', slotErr);
      }
    }

    if (activeSelfJob && !freeForThisSlot) {
      // Check if they have at least one online worker who is free
      let hasFreeWorker = false;
      try {
        const Worker = require('../../models/Worker');
        const onlineWorkers = await Worker.find({
          vendorId: vendorId,
          status: 'ONLINE'
        }).select('_id');

        if (onlineWorkers.length > 0) {
          const workerIds = onlineWorkers.map(w => w._id);
          const activeWorkerJobs = await Booking.find({
            workerId: { $in: workerIds },
            status: { $in: ['accepted', 'assigned', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed'] },
            'consultantRecommendation.submittedAt': null
          }).select('workerId');

          const busyWorkerIds = new Set(activeWorkerJobs.map(job => job.workerId?.toString()));
          hasFreeWorker = onlineWorkers.some(w => !busyWorkerIds.has(w._id.toString()));
        }
      } catch (workerErr) {
        console.error('[AcceptBooking] Failed to evaluate worker availability:', workerErr);
      }

      if (!hasFreeWorker) {
        return res.status(400).json({
          success: false,
          message: 'You already have an active self-job and no free workers available. Complete it before accepting another.'
        });
      }
    }

    const booking = bookingCheck;
    const isInstant = booking.bookingType === 'instant';
    const statusToSet = isInstant ? BOOKING_STATUS.CONFIRMED : BOOKING_STATUS.ACCEPTED;

    // A vendor with nobody to hand the job off to has only one real choice, so skip the
    // "Do it Myself / Assign Worker" prompt and self-assign right on accept. A vendor who does
    // have workers keeps the existing behaviour (scheduled bookings ask; instant bookings still
    // auto self-assign, same as before) — this only changes the no-worker case.
    let hasWorkers = false;
    try {
      // Category-aware, not a raw worker count — a vendor whose only workers are in a different
      // category has nobody eligible for THIS booking either. See workerMatchHelper.js.
      const { hasEligibleWorkerForBooking } = require('../../utils/workerMatchHelper');
      hasWorkers = await hasEligibleWorkerForBooking(vendorId, booking);
    } catch (workerCountErr) {
      console.error('[AcceptBooking] Failed to check vendor worker count:', workerCountErr);
    }

    const isSelfJobToSet = !hasWorkers ? true : (isInstant ? (activeSelfJob ? false : true) : false);

    // Check if the booking is already accepted by another vendor
    if (booking.vendorId && booking.vendorId.toString() !== vendorId.toString()) {
      return res.status(409).json({
        success: false,
        code: 'BOOKING_ALREADY_TAKEN',
        message: 'Sorry, this job has already been accepted by another vendor.'
      });
    }

    // Verify booking is in an acceptable state
    const allowedStatuses = [BOOKING_STATUS.REQUESTED, BOOKING_STATUS.SEARCHING, 'pending_admin'];
    if (!allowedStatuses.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        code: 'BOOKING_ALREADY_TAKEN',
        message: 'Booking is no longer available.'
      });
    }

    // Minimum Wallet Balance Check — MUST run before the atomic claim below. It used to run
    // after: the claim already set vendorId/status on the booking, and this check's 400 reply on
    // insufficient balance never rolled that back. So a vendor without enough credits silently
    // "claimed" the booking on their way to being rejected — every other vendor who still had
    // the pop-up open then got "already accepted by another vendor" on a job nobody had actually
    // accepted. Checking here, before anything touches the booking, means a failed check never
    // claims it, and the job stays open for the next vendor to accept.
    const Vendor = require('../../models/Vendor');
    const Category = require('../../models/Category');
    const vendorDoc = await Vendor.findById(vendorId);
    if (!vendorDoc) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found.' });
    }

    let minWalletBalanceRs = 0;
    try {
      const categoryDoc = await Category.findById(booking.categoryId).select('minWalletBalance').lean();
      if (categoryDoc && categoryDoc.minWalletBalance > 0) {
        minWalletBalanceRs = categoryDoc.minWalletBalance;
      }
    } catch (err) {
      console.error('Error fetching category minWalletBalance:', err);
    }

    const { rupeesToCredits, creditsToRupees, getWalletCreditValue } = require('../../utils/walletCreditHelper');
    const creditRate = await getWalletCreditValue();

    // The vendor's usable balance for accepting bookings incorporates BOTH job earnings and admin incentives
    const totalRupeeBalance = (Number(vendorDoc.wallet?.earnings) || 0) + (Number(vendorDoc.wallet?.incentives) || 0);
    const balanceInCredits = totalRupeeBalance / creditRate;
    let vendorCredits = Math.max(Number(vendorDoc.wallet?.credits) || 0, balanceInCredits);

    // If wallet.credits was out of sync with (earnings + incentives), align it in the background
    if ((Number(vendorDoc.wallet?.credits) || 0) < balanceInCredits) {
      Vendor.updateOne({ _id: vendorId }, { $set: { 'wallet.credits': balanceInCredits } }).catch(() => {});
    }

    if (minWalletBalanceRs > 0) {
      const requiredMinCredits = await rupeesToCredits(minWalletBalanceRs);
      // If vendor has neither the minimum category balance nor enough credits/rupees:
      if (vendorCredits < requiredMinCredits && totalRupeeBalance < minWalletBalanceRs) {
        return res.status(400).json({
          success: false,
          code: 'WALLET_RECHARGE_REQUIRED',
          requiredAmount: minWalletBalanceRs,
          requiredCredits: requiredMinCredits,
          currentCredits: vendorCredits,
          currentBalance: Math.max(vendorCredits * creditRate, totalRupeeBalance),
          message: `Please recharge your wallet with ₹${minWalletBalanceRs} (${requiredMinCredits.toFixed(2)} Credits) — this category requires a minimum wallet balance of ₹${minWalletBalanceRs} to accept bookings.`
        });
      }
    }

    // Atomically claim this booking RIGHT NOW — this single DB-level compare-and-swap is what
    // actually decides who wins when a broadcast wave notifies many vendors at once (e.g. 20
    // vendors get the pop-up simultaneously) and more than one taps Accept within the same
    // instant. Everything above this point only checked the in-memory `booking` object loaded
    // independently by THIS request — two concurrent requests could both pass those checks
    // (both see vendorId: null from their own fetch) and, without this atomic step, whichever
    // one's `booking.save()` reached MongoDB last would silently win, potentially clobbering the
    // other vendor's acceptance. The filter (`vendorId: null`, status still in allowedStatuses)
    // guarantees only the first request to reach MongoDB actually claims it; every other
    // concurrent request gets `null` back and is correctly told the job is already taken.
    //
    // The filter matches a booking that is EITHER unclaimed (`vendorId: null` — the normal
    // broadcast case) OR already pre-assigned to this same vendor. That second case is what an
    // admin manual assignment produces: assignVendor sets booking.vendorId to the chosen vendor
    // and status to 'requested' before the vendor has responded. With a strict `vendorId: null`
    // filter that booking could never be claimed, so every admin-assigned job failed here and
    // told the vendor it had "already been accepted by another vendor" — while no one had
    // accepted it at all.
    //
    // Race safety is unchanged: another vendor's id matches neither branch, and the status
    // moves out of allowedStatuses on the first successful claim, so a double-tap from the same
    // vendor cannot claim (or charge an acceptance fee) twice.
    const claimResult = await Booking.findOneAndUpdate(
      {
        _id: id,
        status: { $in: allowedStatuses },
        $or: [{ vendorId: null }, { vendorId: vendorId }]
      },
      { $set: { vendorId, status: statusToSet } },
      { new: false }
    );
    if (!claimResult) {
      return res.status(409).json({
        success: false,
        code: 'BOOKING_ALREADY_TAKEN',
        message: 'Sorry, this job has already been accepted by another vendor.'
      });
    }

    // Calculate estimated vendorShare (payout) based on Admin Pricing Config or Package Payouts.
    // Summed across every booked item — a booking can bundle several packages together.
    let packageVendorPayout = 0;
    try {
      const Service = require('../../models/Service');
      const serviceDoc = await Service.findById(booking.serviceId);
      packageVendorPayout = calculateTotalPackagePayout(serviceDoc, booking.bookedItems);
    } catch (err) {
      console.error('Error finding package vendor payout during accept:', err);
    }

    const PricingConfig = require('../../models/PricingConfig');
    let pricing = null;
    let pricings = [];
    let totalVendorPayoutBaseFromPricing = 0;
    if (booking.serviceId) {
      pricings = await PricingConfig.find({ serviceId: booking.serviceId });
      // Zone/variant-aware selection, shared with getBookingById's pop-up preview and the
      // payout engine — see pricingResolver.js's own doc comment for why this must be the one
      // place this logic lives. This used to be reimplemented here by zoneId/cityId/brandId
      // alone with no variantId check at all, so a service with several priced variants (e.g.
      // ₹14 / ₹18 / ₹28 acceptance fee) could match ANY of their PricingConfig rows for the
      // zone — whichever came first — regardless of which variant was actually booked. The
      // preview pop-up (resolvePricingRow-based) showed the correct fee; this is what actually
      // got charged, and the two could silently disagree.
      const { resolvePricingRow, resolveTotalVendorPayoutBase } = require('../../utils/pricingResolver');
      pricing = resolvePricingRow(pricings, booking);
      // Sums every distinct booked variant's own payout (e.g. two different services booked
      // together) instead of resolving a single row and multiplying by the whole booking's
      // quantity, which only ever paid for whichever ONE service `pricing` above matched.
      totalVendorPayoutBaseFromPricing = resolveTotalVendorPayoutBase(pricings, booking).totalPayoutBase;
    }

    let calculatedVendorShare = 0;
    let customItemsPayoutSum = 0;
    let hasCustomItems = false;
    // Lines of several DIFFERENT services in one booking: each priced on its own service
    // (utils/bookingPayout.js). null for a single-service booking — the logic below is unchanged.
    const { resolveMultiServicePayout } = require('../../utils/bookingPayout');
    const multiServicePayout = await resolveMultiServicePayout(booking);

    if (booking.dynamicFields && booking.dynamicFields.length > 0) {
      try {
        const Service = require('../../models/Service');
        const serviceDoc = await Service.findById(booking.serviceId);
        if (serviceDoc && serviceDoc.serviceGroups) {
          booking.dynamicFields.forEach(field => {
            const valStr = String(field.value || '');
            serviceDoc.serviceGroups.forEach(group => {
              group.items.forEach(item => {
                // If this item is present in the dynamic field value, add its payout
                if (valStr.toLowerCase().includes(item.title.toLowerCase())) {
                  customItemsPayoutSum += (item.vendorPayout || 0);
                  hasCustomItems = true;
                }
              });
            });
          });
        }
      } catch (err) {
        console.error('Error parsing custom items payout:', err);
      }
    }

    if (multiServicePayout) {
      calculatedVendorShare = multiServicePayout.totalPayoutBase;
    } else if (packageVendorPayout > 0) {
      calculatedVendorShare = packageVendorPayout;
    } else if (hasCustomItems && customItemsPayoutSum > 0) {
      calculatedVendorShare = customItemsPayoutSum;
    } else if (pricing) {
      calculatedVendorShare = totalVendorPayoutBaseFromPricing;
    } else {
      const Settings = require('../../models/Settings');
      const settings = await Settings.findOne({ type: 'global' });
      const serviceSplitPct = settings?.servicePayoutPercentage ?? 70;
      const serviceGstPct = settings?.serviceGstPercentage ?? 18;
      
      const isPlanBooking = booking.paymentMethod === 'plan_benefit';
      const basePriceRaw = booking.basePrice || 0;
      const originalGST = isPlanBooking ? 0 : (booking.tax > 0 ? parseFloat(booking.tax.toFixed(2)) : parseFloat((basePriceRaw * (serviceGstPct / 100)).toFixed(2)));
      const originalServiceBase = isPlanBooking ? 0 : (booking.tax > 0 ? basePriceRaw : parseFloat((basePriceRaw - originalGST).toFixed(2)));
      
      calculatedVendorShare = parseFloat((originalServiceBase * (serviceSplitPct / 100)).toFixed(2));
    }

    if (booking.bookingType === 'instant') {
      const Settings = require('../../models/Settings');
      const settings = await Settings.findOne({ type: 'global' });
      const vendorInstantMarkupShare = settings?.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
      calculatedVendorShare = parseFloat((calculatedVendorShare + vendorInstantMarkupShare).toFixed(2));
    }

    // Lead Deduction (Credits System) — the minimum-balance check itself now runs before the
    // atomic claim below (see comment there); vendorDoc/minWalletBalanceRs/vendorCredits are
    // already in scope from that earlier check.

    // Deduction Logic (Capped at minWalletBalance) — summed across every booked item, not
    // just the first one. A booking with 2 packages (₹10 + ₹35 acceptance fee each) must charge
    // ₹45 (4.5 credits) total, not just the first package's ₹10 (1 credit).
    let acceptanceFee = 0;

    try {
      const Service = require('../../models/Service');
      const serviceDoc = await Service.findById(booking.serviceId).select('serviceType packages serviceGroups variants').lean();
      acceptanceFee = calculateTotalAcceptanceFee(serviceDoc, booking.bookedItems);

      // A booking can also bundle several free-form "variant" add-ons picked together (e.g.
      // "AC Switchboard Installation" + "1 Switch") instead of fixed packages — each has its
      // own vendorAcceptanceFee on a per-variant PricingConfig row, so it must be summed too
      // rather than falling through to a single arbitrary PricingConfig record below.
      if (acceptanceFee === 0) {
        acceptanceFee = calculateVariantAcceptanceFee(serviceDoc, booking.dynamicFields, pricings, {
          zoneId: booking.zoneId,
          cityId: booking.cityId,
          brandId: booking.brandId
        });
      }

      // Several SEPARATE bookedItems, each its own variant-based service line (e.g. two
      // different services booked together) — sum each distinct variant's own fee once, rather
      // than falling through to a single arbitrary PricingConfig record below. Deduplicated by
      // variantId, so the same variant added multiple times is still only charged once.
      if (acceptanceFee === 0) {
        acceptanceFee = calculateAcceptanceFeeForBookedVariants(booking, pricings, { zoneId: booking.zoneId });
      }
    } catch (err) {
      console.error('[AcceptBooking] Error checking sub-package acceptance fee:', err);
    }

    // Fallback: Use PricingConfig
    if (acceptanceFee === 0) {
      acceptanceFee = (pricing && pricing.vendorAcceptanceFee) ? Number(pricing.vendorAcceptanceFee) : 0;
    }

    // ₹-per-Credit rate is admin-configurable (Settings.walletCreditValue) — see walletCreditHelper.js
    const requiredCreditsToDeduct = acceptanceFee > 0 ? (await rupeesToCredits(acceptanceFee)) : 0;

    if (requiredCreditsToDeduct > 0) {
      if (vendorCredits < requiredCreditsToDeduct && totalRupeeBalance < acceptanceFee) {
        // Fallback check — release claim if balance is insufficient
        await Booking.updateOne(
          { _id: id },
          { $set: { vendorId: claimResult.vendorId, status: claimResult.status } }
        );
        return res.status(400).json({
          success: false,
          code: 'WALLET_RECHARGE_REQUIRED',
          requiredAmount: acceptanceFee,
          requiredCredits: requiredCreditsToDeduct,
          currentCredits: vendorCredits,
          currentBalance: Math.max(vendorCredits * creditRate, totalRupeeBalance),
          message: `Insufficient balance. You need ${requiredCreditsToDeduct.toFixed(2)} Credits (₹${acceptanceFee}) to accept this lead.`
        });
      }

      // Deduct from wallet.credits AND proportionately from incentives / earnings
      const feeInRupees = acceptanceFee;
      let decIncentives = 0;
      let decEarnings = 0;

      const currentIncentives = Number(vendorDoc.wallet?.incentives) || 0;
      if (currentIncentives >= feeInRupees) {
        decIncentives = feeInRupees;
      } else if (currentIncentives > 0) {
        decIncentives = currentIncentives;
        decEarnings = feeInRupees - currentIncentives;
      } else {
        decEarnings = feeInRupees;
      }

      // Atomic update
      const updateResult = await Vendor.updateOne(
        { _id: vendorId },
        {
          $inc: {
            'wallet.credits': -requiredCreditsToDeduct,
            'wallet.frozenCredits': requiredCreditsToDeduct,
            ...(decIncentives > 0 ? { 'wallet.incentives': -decIncentives } : {}),
            ...(decEarnings > 0 ? { 'wallet.earnings': -decEarnings } : {})
          }
        }
      );

      if (updateResult.modifiedCount === 0) {
        await Booking.updateOne(
          { _id: id },
          { $set: { vendorId: claimResult.vendorId, status: claimResult.status } }
        );
        return res.status(400).json({
          success: false,
          code: 'WALLET_RECHARGE_REQUIRED',
          message: `Insufficient balance. You need ${requiredCreditsToDeduct.toFixed(2)} Credits (₹${acceptanceFee}) to accept this lead.`
        });
      }

      // The fee is a HOLD, not platform income: it is frozen against this booking (vendor sees it as
      // "Frozen", admin gets a freeze entry in history, no revenue is booked) and released back to
      // the vendor when the work is done or the booking is cancelled — see leadFeeHoldService.js.
      const { recordLeadFeeHold } = require('../../services/leadFeeHoldService');
      await recordLeadFeeHold({
        vendorId,
        booking,
        amount: acceptanceFee,
        credits: requiredCreditsToDeduct,
        fromIncentives: decIncentives,
        fromEarnings: decEarnings
      });
    }

    // Update booking properties & calculate Live Accept Distance
    booking.vendorId = vendorId;
    booking.acceptedAt = new Date();
    booking.status = statusToSet;
    booking.isSelfJob = isSelfJobToSet;
    // A vendor with no eligible worker is fully assigned to self as soon as Accept succeeds.
    // Leaving assignedAt null made the detail response/UI treat it as unassigned and offer the
    // redundant "Do it Myself" action even though isSelfJob was already true.
    if (isSelfJobToSet) {
      booking.workerId = null;
      booking.assignedAt = booking.assignedAt || new Date();
    }
    booking.assignedByAdmin = booking.assignedByAdmin || false;
    booking.vendorShare = calculatedVendorShare;

    // Live Distance Calculation on Accept
    try {
      const { calculateDistance } = require('../../services/locationService');
      const reqLat = req.body.lat !== undefined ? parseFloat(req.body.lat) : null;
      const reqLng = req.body.lng !== undefined ? parseFloat(req.body.lng) : null;

      let vLat = reqLat;
      let vLng = reqLng;

      // Fallback to vendor stored location/address if live GPS not passed in request body
      if ((vLat === null || isNaN(vLat)) && vendorDoc) {
        if (Array.isArray(vendorDoc.zoneLocations) && vendorDoc.zoneLocations.length > 0 && booking.zoneId) {
          const bZoneIdStr = booking.zoneId.toString();
          const matchedZLoc = vendorDoc.zoneLocations.find(zl => zl && zl.zoneId && (zl.zoneId.toString() === bZoneIdStr || (zl.zoneId._id && zl.zoneId._id.toString() === bZoneIdStr)));
          if (matchedZLoc && Number.isFinite(matchedZLoc.lat) && Number.isFinite(matchedZLoc.lng)) {
            vLat = matchedZLoc.lat;
            vLng = matchedZLoc.lng;
          }
        }
        if (vLat === null || isNaN(vLat)) {
          vLat = vendorDoc.location?.lat || vendorDoc.address?.lat || (vendorDoc.geoLocation?.coordinates ? vendorDoc.geoLocation.coordinates[1] : null);
          vLng = vendorDoc.location?.lng || vendorDoc.address?.lng || (vendorDoc.geoLocation?.coordinates ? vendorDoc.geoLocation.coordinates[0] : null);
        }
      }

      const uLat = booking.address?.lat;
      const uLng = booking.address?.lng;

      if (vLat && vLng && uLat && uLng) {
        const distKm = calculateDistance({ lat: uLat, lng: uLng }, { lat: vLat, lng: vLng });
        booking.acceptedDistanceKm = parseFloat(distKm.toFixed(2));
        booking.acceptLocation = { lat: vLat, lng: vLng };
        console.log(`[AcceptBooking] Calculated live distance: ${booking.acceptedDistanceKm} km for booking ${booking._id}`);
      }
    } catch (distErr) {
      console.error('[AcceptBooking] Live distance calculation error:', distErr);
    }

    await booking.save();

    if (booking.isConsultation) {
      try {
        const PaintingConsultation = require('../../models/PaintingConsultation');
        let consultation = await PaintingConsultation.findOne({ bookingId: booking._id });
        if (!consultation) {
          const User = require('../../models/User');
          const user = await User.findById(booking.userId);
          
          // the survey's choices are saved on the booking itself (older ones on the booked item)
          const cField = (name) => ((booking.dynamicFields && booking.dynamicFields.length) ? booking.dynamicFields : (booking.bookedItems?.[0]?.dynamicFields || [])).find(f => f.name === name)?.value;
          const propertyType = cField('propertyType') || '1BHK';
          const projectType = cField('projectType') || 'INTERIOR';
          const scope = cField('scope') || 'Custom Painting Consultation';
          let estimate = null;
          try { estimate = cField('estimateSnapshot') ? JSON.parse(cField('estimateSnapshot')) : null; } catch (e) { estimate = null; }
          const estimateServiceId = cField('estimateServiceId') || null;
          
          consultation = await PaintingConsultation.create({
            userId: booking.userId,
            userPhone: user ? user.phone : (booking.contactDetails?.phone || ''),
            bookingId: booking._id,
            vendorId: vendorId,
            status: 'ACCEPTED_BY_VENDOR',
            propertyType,
            estimateServiceId: estimateServiceId && /^[a-f0-9]{24}$/i.test(estimateServiceId) ? estimateServiceId : null,
            estimate,
            wizardData: {
              projectType,
              customAreaName: scope
            },
            address: {
              street: booking.address.addressLine1 || '',
              city: booking.address.city || '',
              state: booking.address.state || '',
              pincode: booking.address.pincode || '',
              fullAddress: `${booking.address.addressLine1 || ''}, ${booking.address.city || ''}, ${booking.address.state || ''} ${booking.address.pincode || ''}`.trim()
            }
          });
          
          booking.consultationId = consultation._id;
          await booking.save();
        }
      } catch (err) {
        console.error('[AcceptBooking] Failed to create PaintingConsultation sync:', err);
      }
    }

    const updatedBooking = booking;

    // Booking successfully accepted by THIS vendor

    // Update vendor availability to ON_JOB / RESERVED depending on bookingType
    if (booking.bookingType === 'instant') {
      // Record the reservation, then let the business rule decide availability.
      //
      // This used to hard-set availability: 'ON_JOB'. _buildVendorQuery requires
      // availability: 'AVAILABLE', so a vendor with three online workers who accepted ONE
      // instant job became invisible to every subsequent dispatch — even with two workers
      // sitting idle — until some later assign/complete/payment event happened to call
      // updateWorkStatus. Vendor.updateWorkStatus already encodes the correct rule (active
      // self-jobs, the admin's busy buffer, and the free-online-worker escape hatch), so the
      // accept path defers to it rather than keeping a second, cruder copy of the decision.
      //
      // A solo vendor is still marked busy: their instant job is a self-job, and with no
      // online worker to fall back on updateWorkStatus resolves to ON_JOB exactly as before.
      await Vendor.findByIdAndUpdate(vendorId, {
        reservedBookingId: booking._id,
        reservedFrom: new Date()
      });
      const resolvedStatus = await Vendor.updateWorkStatus(vendorId);
      console.log(
        `[AcceptBooking] Vendor ${vendorId} accepted instant booking ${booking._id}; ` +
        `updateWorkStatus resolved workStatus=${resolvedStatus} (free workers keep the vendor dispatchable).`
      );
    } else if (vendorDoc.availability !== 'ON_JOB') {
      // Scheduled booking availability logic. A vendor who accepts a later slot while on a job
      // stays ON_JOB, so accepting it does not open them up to instant bookings mid-job.
      const slotStart = parseScheduledStartTime(booking.scheduledDate, booking.timeSlot?.start || booking.scheduledTime);
      const reservedFrom = new Date(slotStart.getTime() - 60 * 60 * 1000); // 1 hour before slot starts

      await Vendor.findByIdAndUpdate(vendorId, {
        reservedFrom,
        reservedBookingId: booking._id,
        availabilityStatus: 'ONLINE',
        availability: 'AVAILABLE',
        workStatus: 'available'
      });
    }

    // Update BookingRequest statuses
    const BookingRequest = require('../../models/BookingRequest');

    // Mark this vendor's request as ACCEPTED
    await BookingRequest.findOneAndUpdate(
      { bookingId: id, vendorId },
      { status: 'ACCEPTED', respondedAt: new Date() }
    );

    // Mark all other vendors' requests as EXPIRED/CANCELLED
    await BookingRequest.updateMany(
      { bookingId: id, vendorId: { $ne: vendorId } },
      { status: 'EXPIRED', respondedAt: new Date() }
    );

    // Check payment status correction (if needed, though we set CONFIRMED above)
    if (booking.paymentMethod === 'plan_benefit' && booking.paymentStatus === PAYMENT_STATUS.SUCCESS) {
      // already good
    }

    // NOTIFY OTHER VENDORS to remove this job
    // Use the stored notifiedVendors list
    const io = req.app.get('io');
    if (io && booking.notifiedVendors && booking.notifiedVendors.length > 0) {
      console.log(`[AcceptBooking] Notifying ${booking.notifiedVendors.length} other vendors that job ${booking._id} was taken`);
      const { dismissVendorBookingAlert } = require('../../services/firebaseAdmin');
      booking.notifiedVendors.forEach(otherVendorId => {
        // Skip the current vendor
        if (otherVendorId.toString() !== vendorId.toString()) {
          const room = `vendor_${otherVendorId.toString()}`;
          console.log(`[AcceptBooking] Emitting booking_taken to room: ${room}`);
          io.to(room).emit('booking_taken', {
            bookingId: booking._id.toString(), // Ensure string for frontend comparison
            message: 'This job has been accepted by someone else.'
          });
          // Socket-only reaches a vendor whose app is actually open right now — this also closes
          // the OS push notification already sitting in a backgrounded/closed vendor's tray.
          dismissVendorBookingAlert(otherVendorId, booking._id).catch(() => {});
        }
      });
    } else {
      console.log('[AcceptBooking] No other vendors to notify or io not available');
    }

    // Emit real-time updates to USER
    if (io) {
      const isAcceptedOnly = booking.status === BOOKING_STATUS.ACCEPTED;
      const message = isAcceptedOnly
        ? 'Vendor has accepted your request. Worker not assigned yet.'
        : 'Vendor has accepted your request. Your booking is confirmed!';

      io.to(`user_${booking.userId}`).emit('booking_accepted', {
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        vendor: {
          id: vendorId,
          name: req.user.name,
          businessName: req.user.businessName
        },
        message
      });

      io.to(`booking_${booking._id}`).emit('booking_accepted', {
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        vendor: {
          id: vendorId,
          name: req.user.name,
          businessName: req.user.businessName
        },
        status: booking.status,
        message
      });

      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        message: isAcceptedOnly ? 'Vendor accepted, worker not assigned yet' : 'Vendor has accepted your request'
      });

      io.to(`booking_${booking._id}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        vendor: {
          id: vendorId,
          name: req.user.name,
          businessName: req.user.businessName
        },
        message: isAcceptedOnly ? 'Vendor accepted, worker not assigned yet' : 'Vendor has accepted your request'
      });

      // Emit real-time update to ADMINS
      const adminPayload = {
        bookingId: booking._id.toString(),
        bookingNumber: booking.bookingNumber,
        status: booking.status,
        vendor: {
          id: vendorId,
          name: req.user.name,
          businessName: req.user.businessName
        },
        message: `Vendor ${req.user.businessName || req.user.name} accepted booking #${booking.bookingNumber}`
      };
      io.to('all_admins').emit('admin_booking_accepted', adminPayload);
      io.to('all_admins').emit('booking_updated', adminPayload);
    }

    // Send notification to user
    const isAcceptedOnly = booking.status === BOOKING_STATUS.ACCEPTED;
    const notificationMessage = isAcceptedOnly
      ? `Your booking ${booking.bookingNumber} is accepted! ${req.user.businessName || req.user.name} has accepted the job and will assign a worker soon.`
      : `Your booking ${booking.bookingNumber} is confirmed! ${req.user.businessName || req.user.name} will arrive at scheduled time.`;

    createNotification({
      userId: booking.userId,
      type: 'booking_accepted',
      title: isAcceptedOnly ? 'Booking Accepted!' : 'Booking Confirmed!',
      message: notificationMessage,
      relatedId: booking._id,
      relatedType: 'booking',
      pushData: {
        type: 'booking_accepted',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
        // dataOnly: true // Ensure user sees this
      }
    });

    // Send Push Notification to user (handled by createNotification)

    res.status(200).json({
      success: true,
      message: 'Booking accepted successfully',
      data: booking
    });
  } catch (error) {
    console.error('Accept booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to accept booking. Please try again.'
    });
  }
};

/**
 * Reject booking
 * IMPORTANT: This only marks the vendor's rejection, NOT the booking itself.
 * Booking stays SEARCHING so other vendors can accept.
 */
const rejectBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { id } = req.params;
    const { reason } = req.body;

    // Find booking
    const booking = await Booking.findOne({
      _id: id,
      $or: [
        { notifiedVendors: vendorId },
        { vendorId: vendorId },
        { vendorId: null, status: { $in: [BOOKING_STATUS.REQUESTED, BOOKING_STATUS.SEARCHING] } }
      ]
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or not available for rejection'
      });
    }

    const validStatuses = [BOOKING_STATUS.PENDING, BOOKING_STATUS.REQUESTED, BOOKING_STATUS.SEARCHING];
    if (!validStatuses.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot reject booking with status: ${booking.status}`
      });
    }

    // Update BookingRequest for this vendor
    const BookingRequest = require('../../models/BookingRequest');
    await BookingRequest.findOneAndUpdate(
      { bookingId: id, vendorId },
      {
        status: 'REJECTED',
        respondedAt: new Date(),
        rejectReason: reason || 'Rejected by vendor'
      }
    );

    // Check if this booking was specifically assigned to this vendor by admin
    const isAdminAssigned = booking.assignedByAdmin || (booking.status === BOOKING_STATUS.REQUESTED && booking.vendorId?.toString() === vendorId.toString());

    if (isAdminAssigned) {
      const Vendor = require('../../models/Vendor');
      const vendorDoc = await Vendor.findById(vendorId).select('name businessName').lean();
      const vendorName = vendorDoc?.businessName || vendorDoc?.name || 'Vendor';

      booking.status = 'pending_admin';
      booking.vendorId = null;
      booking.assignedByAdmin = false;
      booking.isSelfJob = false;
      booking.adminAssignExpiresAt = null;
      booking.notifiedVendors = [];
      booking.cancellationReason = `Assigned vendor (${vendorName}) declined the booking: ${reason || 'Declined by vendor'}. Awaiting admin re-assignment.`;

      await booking.save();

      // Notify all admins via DB notification and Socket
      try {
        const User = require('../../models/User');
        const { createNotification } = require('../notificationControllers/notificationController');
        const admins = await User.find({ role: 'ADMIN' });
        const notificationData = {
          userId: null,
          vendorId: null,
          workerId: null,
          type: 'admin_booking_requested',
          title: 'Manual Reassignment Needed',
          message: `Vendor ${vendorName} declined booking #${booking.bookingNumber}. Please reassign.`,
          priority: 'high',
          pushData: {
            type: 'admin_booking_requested',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        };
        await Promise.all(admins.map(admin => createNotification({ ...notificationData, adminId: admin._id })));
      } catch (err) {
        console.error('[RejectBooking] Admin notification error:', err);
      }

      try {
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          const payload = {
            bookingId: booking._id.toString(),
            bookingNumber: booking.bookingNumber,
            vendorName,
            status: 'pending_admin',
            message: `Vendor ${vendorName} declined booking #${booking.bookingNumber}. Please reassign.`
          };
          io.to('all_admins').emit('admin_booking_rejected', payload);
          io.to('all_admins').emit('admin_booking_requested', payload);
          io.to(`booking_${booking._id.toString()}`).emit('booking_updated', payload);
          io.to(`user_${booking.userId.toString()}`).emit('booking_updated', payload);
        }
      } catch (sockErr) {
        console.error('[RejectBooking] Socket emission failed:', sockErr);
      }

      return res.status(200).json({
        success: true,
        message: 'Booking declined. Routed back to admin for re-assignment.',
        data: { bookingId: id }
      });
    }

    // Remove vendor from notifiedVendors (they've responded)
    booking.notifiedVendors = booking.notifiedVendors.filter(
      v => v.toString() !== vendorId.toString()
    );

    // Remove from potentialVendors too
    booking.potentialVendors = booking.potentialVendors.filter(
      v => v.vendorId?.toString() !== vendorId.toString()
    );

    // Check if ALL vendors have rejected
    const pendingRequests = await BookingRequest.countDocuments({
      bookingId: id,
      status: { $in: ['PENDING', 'VIEWED'] }
    });

    const remainingPotential = booking.potentialVendors.length;

    if (pendingRequests === 0 && remainingPotential === 0) {
      // No vendors left - route to admin
      booking.status = 'pending_admin';
      booking.vendorId = null;
      booking.assignedByAdmin = false;
      booking.isSelfJob = false;
      booking.cancellationReason = 'All vendors rejected the request. Awaiting admin review.';

      // Notify user that no vendors accepted and routed to admin
      createNotification({
        userId: booking.userId,
        type: 'booking_request',
        title: 'Booking Routing Update',
        message: `No immediate professionals accepted booking ${booking.bookingNumber}. Request has been sent to Admin for manual assignment.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'booking_updated',
          bookingId: booking._id.toString(),
          link: `/user/booking/${booking._id}`
        }
      });

      // Save notification in database for all admins
      try {
        const User = require('../../models/User');
        const { createNotification } = require('../notificationControllers/notificationController');
        const admins = await User.find({ role: 'ADMIN' });
        
        const notificationData = {
          userId: null,
          vendorId: null,
          workerId: null,
          type: 'admin_booking_requested',
          title: 'Manual Assignment Needed',
          message: `Booking #${booking.bookingNumber} has no vendors left. Manual assignment needed.`,
          priority: 'high',
          pushData: {
            type: 'admin_booking_requested',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        };
        
        await Promise.all(
          admins.map(admin =>
            createNotification({ ...notificationData, adminId: admin._id })
          )
        );
      } catch (dbNotifErr) {
        console.error('[RejectBooking] Failed to save admin notification:', dbNotifErr);
      }

      // --- ADD SOCKET NOTIFICATION FOR REAL-TIME UI UPDATE ---
      try {
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          const userIdStr = booking.userId.toString();
          const bookingIdStr = booking._id.toString();

          console.log(`[RejectBooking] No vendors left for booking ${booking.bookingNumber}. Routing to pending_admin. Notifying user_${userIdStr}, all_admins`);

          const payload = {
            bookingId: bookingIdStr,
            bookingNumber: booking.bookingNumber,
            status: 'pending_admin',
            message: 'Booking request sent to admin for manual assignment.'
          };

          // Emit to user room
          io.to(`user_${userIdStr}`).emit('booking_updated', payload);

          // Emit to admins room
          io.to('all_admins').emit('admin_booking_requested', payload);

          // Also emit to specific booking room (as fallback)
          io.to(`booking_${bookingIdStr}`).emit('booking_updated', payload);
        }
      } catch (sockErr) {
        console.error('[RejectBooking] Socket emission failed:', sockErr);
      }
    }
    // Otherwise, booking stays SEARCHING for other vendors

    await booking.save();

    res.status(200).json({
      success: true,
      message: 'Booking rejected successfully',
      data: { bookingId: id }
    });
  } catch (error) {
    console.error('Reject booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reject booking. Please try again.'
    });
  }
};

/**
 * Cancel Accepted Booking (Vendor)
 * Only allowed within 3 minutes of acceptance
 */
const cancelAcceptedBooking = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or not accepted by you'
      });
    }

    // Check if the booking is paid (online, success, paid, completed)
    const isPaid = ['success', 'completed', 'paid'].includes(booking.paymentStatus?.toLowerCase());
    if (isPaid) {
      return res.status(400).json({
        success: false,
        message: 'Paid bookings cannot be cancelled directly. Please submit a cancellation request to the admin.'
      });
    }

    if (!booking.acceptedAt) {
      return res.status(400).json({
        success: false,
        message: 'Booking has no acceptance timestamp'
      });
    }

    const timeSinceAcceptanceMs = Date.now() - new Date(booking.acceptedAt).getTime();
    if (timeSinceAcceptanceMs > 3 * 60 * 1000) { // 3 minutes
      return res.status(400).json({
        success: false,
        message: 'You can only cancel an accepted booking within 3 minutes of accepting it.'
      });
    }

    // Every check passed — the vendor is really backing out, so unfreeze their lead fee.
    await refundVendorLeadFee(booking._id, vendorId);

    // Reset booking to SEARCHING
    booking.vendorId = null;
    booking.workerId = null;
    booking.isSelfJob = false;
    booking.acceptedAt = null;
    booking.assignedAt = null;
    
    // Remove this vendor from potential vendors so they don't get pinged again
    booking.potentialVendors = booking.potentialVendors.filter(v => v.vendorId?.toString() !== vendorId.toString());

    // Also remove from notified vendors so they don't get the 'booking_taken' later
    booking.notifiedVendors = booking.notifiedVendors.filter(v => v.toString() !== vendorId.toString());

    const isPendingAdmin = booking.potentialVendors.length === 0;
    if (isPendingAdmin) {
      booking.status = 'pending_admin';
      booking.cancellationReason = 'Vendor cancelled and no other potential professionals left in area.';
      
      // Save notification in database for all admins
      try {
        const User = require('../../models/User');
        const { createNotification } = require('../notificationControllers/notificationController');
        const admins = await User.find({ role: 'ADMIN' });
        
        const notificationData = {
          userId: null,
          vendorId: null,
          workerId: null,
          type: 'admin_booking_requested',
          title: 'Manual Assignment Needed',
          message: `Booking #${booking.bookingNumber} was cancelled by vendor and has no other vendors left. Manual assignment needed.`,
          priority: 'high',
          pushData: {
            type: 'admin_booking_requested',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        };
        
        await Promise.all(
          admins.map(admin =>
            createNotification({ ...notificationData, adminId: admin._id })
          )
        );
      } catch (dbNotifErr) {
        console.error('[cancelAcceptedBooking] Failed to save admin notification:', dbNotifErr);
      }

      // Socket notification
      try {
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          const userIdStr = booking.userId.toString();
          const bookingIdStr = booking._id.toString();

          const payload = {
            bookingId: bookingIdStr,
            bookingNumber: booking.bookingNumber,
            status: 'pending_admin',
            message: 'Booking request sent to admin for manual assignment.'
          };

          io.to(`user_${userIdStr}`).emit('booking_updated', payload);
          io.to('all_admins').emit('admin_booking_requested', payload);
          io.to(`booking_${bookingIdStr}`).emit('booking_updated', payload);
        }
      } catch (sockErr) {
        console.error('[cancelAcceptedBooking] Socket emission failed:', sockErr);
      }
    } else {
      booking.status = BOOKING_STATUS.SEARCHING;
      booking.currentWave = 1; // Restart waves
      booking.waveStartedAt = new Date(); // Start wave timer now
      
      // Trigger broadcast search to notify other potential vendors immediately
      const { getScheduler } = require('../../services/bookingScheduler');
      const scheduler = getScheduler();
      if (scheduler) {
        scheduler.broadcastBookingSearch(booking._id).catch(err => {
          console.error('[cancelAcceptedBooking] Background broadcast failed:', err);
        });
      }
    }

    await booking.save();

    // Reset Vendor availability
    const Vendor = require('../../models/Vendor');
    await Vendor.findByIdAndUpdate(vendorId, {
      workStatus: 'available',
      availabilityStatus: 'ONLINE',
      availability: 'AVAILABLE',
      reservedBookingId: null,
      reservedFrom: null
    });

    // Notify user and admin
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        message: isPendingAdmin 
          ? 'Vendor cancelled and no other professionals available. Sent to Admin.' 
          : 'Vendor had to cancel. We are searching for another vendor...'
      });
      if (isPendingAdmin) {
        io.to('all_admins').emit('admin_booking_requested', {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          status: 'pending_admin',
          message: 'Booking request sent to admin for manual assignment.'
        });
      }
    }

    res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully and returned to search pool.'
    });

  } catch (error) {
    console.error('Cancel accepted booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel booking. Please try again.'
    });
  }
};

/**
 * Assign worker to booking
 */
const assignWorker = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { id } = req.params;
    const { workerId } = req.body;

    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Enforce 30 minutes before slot start validation (Removed to allow advance scheduling)
    /*
    if (booking.bookingType === 'scheduled') {
      const slotStart = parseScheduledStartTime(booking.scheduledDate, booking.timeSlot?.start || booking.scheduledTime);
      const now = new Date();
      const thirtyMinutesBefore = new Date(slotStart.getTime() - 30 * 60 * 1000);
      if (now < thirtyMinutesBefore) {
        return res.status(400).json({
          success: false,
          message: 'You can only assign a worker or yourself starting 30 minutes before the scheduled time slot.'
        });
      }
    }
    */

    // Handle "Assign to Self"
    if (workerId === 'SELF') {
      if (!booking.isSelfJob) {
        // Same group-sibling exclusion as acceptBooking — a booking from the same multi-category
        // order (bookingGroupId) shouldn't count against the vendor's "one active self-job" limit.
        const { hasConflictingSelfJobForBooking } = require('../../utils/workerMatchHelper');
        const hasSelfConflict = await hasConflictingSelfJobForBooking(vendorId, booking);

        if (hasSelfConflict) {
          return res.status(400).json({
            success: false,
            message: 'You already have an active self-job. Complete it before assigning another to yourself.'
          });
        }
        booking.isSelfJob = true;
      }

      booking.workerId = null; // null means vendor itself
      booking.assignedAt = new Date();

      if (booking.status === BOOKING_STATUS.CONFIRMED || booking.status === BOOKING_STATUS.ACCEPTED) {
        booking.status = BOOKING_STATUS.ASSIGNED;
      }

      await booking.save();

      const Vendor = require('../../models/Vendor');
      await Vendor.findByIdAndUpdate(vendorId, { workStatus: 'busy' });

      // Notify User
      createNotification({
        userId: booking.userId,
        type: 'worker_assigned',
        title: 'Service Provider Assigned',
        message: `Vendor ${req.user.businessName || req.user.name} will handle your booking ${booking.bookingNumber} personally.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'worker_assigned',
          bookingId: booking._id.toString(),
          link: `/user/booking/${booking._id}`
        }
      });

      // Emit socket event for real-time UI refresh
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId}`).emit('booking_updated', {
          bookingId: booking._id,
          status: booking.status,
          message: 'Professional assigned to your booking'
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Assigned to yourself successfully',
        data: booking
      });
    }

    // Verify worker belongs to vendor
    const worker = await Worker.findOne({ _id: workerId, vendorId });
    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found or does not belong to your vendor account'
      });
    }

    // Check if worker is frozen
    if (worker.isFrozen) {
      return res.status(400).json({
        success: false,
        message: 'This worker account is currently frozen and cannot be assigned to new jobs.'
      });
    }

    // Check if worker is ONLINE
    if (worker.status !== 'ONLINE') {
      return res.status(400).json({
        success: false,
        message: 'Worker is currently offline and cannot be assigned to new jobs.'
      });
    }

    // Update booking
    booking.workerId = workerId;
    booking.assignedAt = new Date();
    booking.isSelfJob = false;

    // Set status to ASSIGNED immediately. 
    // If worker rejects, respondToJob logic reverts it to CONFIRMED.
    booking.status = BOOKING_STATUS.ASSIGNED;

    booking.workerResponse = 'PENDING';
    booking.workerAcceptedAt = undefined;

    await booking.save();

    const Vendor = require('../../models/Vendor');
    await Vendor.updateWorkStatus(vendorId);

    // Send notification to user
    createNotification({
      userId: booking.userId,
      type: 'worker_assigned',
      title: 'Service Provider Assigned',
      message: `${worker.name} has been assigned to your booking. Check app for details.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high', // Ensure high priority delivery
      pushData: {
        type: 'worker_assigned',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
        // dataOnly: false // Explicitly false
      }
    });

    // Send notification to worker
    createNotification({
      workerId,
      type: 'booking_created',
      title: 'New Job Assigned',
      message: `You have been assigned to booking ${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking',
      pushData: {
        type: 'job_assigned',
        bookingId: booking._id.toString(),
        link: `/worker/booking/${booking._id}`
      }
    });

    // Send FCM push notification to worker
    // Manual push removed - auto handled by createNotification
    // sendNotificationToWorker(workerId, { ... });

    const io = req.app.get('io');
    if (io) {
      io.to(`worker_${workerId}`).emit('new_job_assigned', {
        bookingId: booking._id,
        serviceName: booking.serviceId?.title || booking.serviceName || 'Service',
        customerName: booking.userId?.name || 'Customer',
        address: booking.address,
        price: booking.finalAmount,
        scheduledDate: booking.scheduledDate,
        scheduledTime: booking.scheduledTime,
      });

      // Notify User in real-time with full assigned worker details
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        message: `${worker.name} assigned to your booking`,
        workerId: {
          _id: worker._id,
          name: worker.name,
          rating: worker.rating || 0,
          totalJobs: worker.totalJobs || 0,
          profilePhoto: worker.profilePhoto
        }
      });
    }

    res.status(200).json({
      success: true,
      message: 'Worker assigned successfully',
      data: booking
    });
  } catch (error) {
    console.error('Assign worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to assign worker. Please try again.'
    });
  }
};

/**
 * Update booking status
 */
const updateBookingStatus = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { id } = req.params;
    const { status, workerPaymentStatus, finalSettlementStatus } = req.body;

    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const oldStatus = booking.status;
    const isStatusChanged = status && status !== oldStatus;

    // Validate status transition if status is changing
    if (isStatusChanged) {
      // 2-minute cancellation limit for vendor after acceptance
      if (status === BOOKING_STATUS.CANCELLED || status === 'cancelled') {
        if (booking.acceptedAt) {
          const acceptedTime = new Date(booking.acceptedAt).getTime();
          const currentTime = Date.now();
          const timeDiffMinutes = (currentTime - acceptedTime) / (1000 * 60);
          if (timeDiffMinutes > 2) {
            return res.status(400).json({
              success: false,
              message: 'Cannot cancel booking after 2 minutes of acceptance.'
            });
          }
        }
      }

      const validTransitions = {
        [BOOKING_STATUS.PENDING]: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.REJECTED, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.AWAITING_PAYMENT]: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.CANCELLED, BOOKING_STATUS.REJECTED],
        [BOOKING_STATUS.CONFIRMED]: [BOOKING_STATUS.ASSIGNED, BOOKING_STATUS.IN_PROGRESS, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.ASSIGNED]: [BOOKING_STATUS.VISITED, BOOKING_STATUS.IN_PROGRESS, BOOKING_STATUS.WORK_DONE, BOOKING_STATUS.WORK_DONE_SUBMITTED, BOOKING_STATUS.COMPLETED, BOOKING_STATUS.CANCELLED, BOOKING_STATUS.AWAITING_NEXT_VISIT, BOOKING_STATUS.JOURNEY_STARTED],
        [BOOKING_STATUS.AWAITING_NEXT_VISIT]: [BOOKING_STATUS.JOURNEY_STARTED, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.VISITED]: [BOOKING_STATUS.WORK_DONE, BOOKING_STATUS.WORK_DONE_SUBMITTED, BOOKING_STATUS.IN_PROGRESS, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.IN_PROGRESS]: [BOOKING_STATUS.WORK_DONE, BOOKING_STATUS.WORK_DONE_SUBMITTED, BOOKING_STATUS.COMPLETED, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.WORK_DONE_SUBMITTED]: [BOOKING_STATUS.WORK_DONE, BOOKING_STATUS.IN_PROGRESS, BOOKING_STATUS.CANCELLED],
        [BOOKING_STATUS.WORK_DONE]: [BOOKING_STATUS.COMPLETED, BOOKING_STATUS.CANCELLED]
      };

      if (!validTransitions[booking.status]?.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status transition from ${booking.status} to ${status}`
        });
      }

      // Update booking status
      booking.status = status;

      if (status === BOOKING_STATUS.IN_PROGRESS && !booking.startedAt) {
        booking.startedAt = new Date();
      }

      if (status === BOOKING_STATUS.WORK_DONE && !booking.completedAt) {
        // Work done timestamp? Maybe reuse/add field? For now leave it.
      }

      if (status === BOOKING_STATUS.COMPLETED) {
        if (oldStatus === BOOKING_STATUS.WORK_DONE && booking.paymentOtp) {
          const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
          if (!isAdminNoOtpBooking(booking)) {
            if (!req.body.otp || req.body.otp !== booking.paymentOtp) {
              return res.status(400).json({ success: false, message: 'Invalid or missing OTP for completion' });
            }
          }
        }
        booking.completedAt = new Date();
        booking.paymentOtp = undefined;
      }
    }

    // Update other fields
    if (workerPaymentStatus) {
      booking.workerPaymentStatus = workerPaymentStatus;
      if (workerPaymentStatus === 'PAID' || workerPaymentStatus === 'SUCCESS') {
        booking.isWorkerPaid = true;
        booking.workerPaidAt = booking.workerPaidAt || new Date();
      }
    }
    if (finalSettlementStatus) booking.finalSettlementStatus = finalSettlementStatus;

    await booking.save();

    // Send completion notification ONLY if status actually changed to COMPLETED
    if (isStatusChanged && status === BOOKING_STATUS.COMPLETED) {
      createNotification({
        userId: booking.userId,
        type: 'booking_completed',
        title: 'Booking Completed',
        message: `Your booking ${booking.bookingNumber} has been completed. Please rate your experience.`,
        relatedId: booking._id,
        relatedType: 'booking',
        pushData: {
          type: 'booking_completed',
          bookingId: booking._id.toString(),
          link: `/user/booking/${booking._id}`
        }
      });

      // SEND INVOICE EMAILS
      try {
        const { sendBookingCompletionEmails } = require('../../services/emailService');
        const fullBooking = await Booking.findById(booking._id)
          .populate('userId')
          .populate('vendorId')
          .populate('serviceId');

        sendBookingCompletionEmails(fullBooking).catch(err => console.error(err));
      } catch (emailErr) {
        console.error('Failed to send completion emails:', emailErr);
      }
    }

    // Emit socket event for real-time UI refresh ONLY if status actually changed
    if (isStatusChanged) {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId}`).emit('booking_updated', {
          bookingId: booking._id,
          status: booking.status,
          message: `Booking status updated to ${booking.status}`
        });
      }
    }

    // Cancelled from the vendor side: unfreeze the held lead fee (idempotent).
    if (isStatusChanged && (status === BOOKING_STATUS.CANCELLED || status === 'cancelled')) {
      await refundVendorLeadFee(booking._id, vendorId).catch(err => console.error('[UpdateStatus] Lead fee unfreeze failed:', err));
    }

    // ── Update Vendor Performance Stats & Availability ──
    if (status === BOOKING_STATUS.COMPLETED || status === BOOKING_STATUS.CANCELLED) {
      try {
        const { updateVendorStats } = require('../../utils/vendorStatsHelper');
        updateVendorStats(vendorId);

        // Also free up the vendor's availability so they appear online to new users
        const Vendor = require('../../models/Vendor');
        await Vendor.findByIdAndUpdate(vendorId, { availability: 'AVAILABLE' });
        await Vendor.updateWorkStatus(vendorId);
      } catch (statsErr) {
        console.error('Error updating vendor stats after status change:', statsErr);
      }
    }

    res.status(200).json({
      success: true,
      message: `Booking status updated successfully`,
      data: booking
    });
  } catch (error) {
    console.error('Update booking status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update booking status. Please try again.'
    });
  }
};

/**
 * Add vendor notes to booking
 */
const addVendorNotes = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { id } = req.params;
    const { notes } = req.body;

    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Update booking
    booking.vendorNotes = notes;

    await booking.save();

    res.status(200).json({
      success: true,
      message: 'Notes added successfully',
      data: booking
    });
  } catch (error) {
    console.error('Add vendor notes error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add notes. Please try again.'
    });
  }
};

/**
 * Start Self Job (Vendor performing job)
 */
const startSelfJob = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // Ensure no worker is assigned (or self-assigned flag?) implementation assumes workerId null means unassigned or self?
    // User says: "if vendor didn't assignes to worker and do himself"
    // Usually means workerId is null.
    if (!isWorkerRole && booking.workerId) {
      return res.status(400).json({ success: false, message: 'Worker is assigned to this booking. You cannot start it yourself unless you unassign worker.' });
    }

    if (booking.status !== BOOKING_STATUS.CONFIRMED && booking.status !== BOOKING_STATUS.ASSIGNED) {
      // Allow ASSIGNED if we consider "Self Assigned" as a state? 
      // If workerId is null, status usually CONFIRMED.
      // But lets allow generic flow.
    }

    // Status Check
    const allowed = [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.ASSIGNED, BOOKING_STATUS.AWAITING_PAYMENT, BOOKING_STATUS.AWAITING_NEXT_VISIT];
    if (!allowed.includes(booking.status) && booking.status !== BOOKING_STATUS.ACCEPTED) { // flexible
      // check strict
    }

    const {
      isMultiVisitBooking,
      syncVisitOnJourneyStart
    } = require('../../services/visitLifecycleService');

    // No OTP here — Start Journey just means the vendor is on the way, nothing to verify yet.
    // This used to generate and send an OTP at this step too, so the customer got the SAME code
    // twice (once now, unusable until the vendor actually arrives, and again at Reached) — easy
    // to mix up which one is current. The real verification OTP is generated once, at
    // vendorReachedLocation below, the moment it's actually needed.
    booking.status = BOOKING_STATUS.JOURNEY_STARTED;
    booking.journeyStartedAt = new Date();
    if (!isWorkerRole) {
      booking.assignedAt = new Date(); // Implicitly assigned to self now
    }

    await booking.save();

    if (isMultiVisitBooking(booking)) {
      await syncVisitOnJourneyStart(booking, null);
    }

    if (booking.isConsultation) {
      try {
        const PaintingConsultation = require('../../models/PaintingConsultation');
        await PaintingConsultation.findOneAndUpdate(
          { bookingId: booking._id },
          { status: 'VENDOR_EN_ROUTE' }
        );
      } catch (err) {
        console.error('[StartJourney] Failed to update PaintingConsultation status:', err);
      }
    }

    if (isWorkerRole) {
      const Worker = require('../../models/Worker');
      await Worker.findByIdAndUpdate(vendorId, {
        status: 'BUSY'
      });
    } else {
      const Vendor = require('../../models/Vendor');
      await Vendor.findByIdAndUpdate(vendorId, {
        availability: 'ON_JOB',
        workStatus: 'busy',
        availabilityStatus: 'BUSY'
      });
    }

    // Notify user — no OTP at this step (see comment above).
    const { createNotification } = require('../notificationControllers/notificationController');
    createNotification({
      userId: booking.userId,
      type: 'worker_started',
      title: 'Vendor Started Journey',
      message: 'Vendor is on the way!',
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'journey_started',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
      }
    });

    // Send FCM push notification to user
    // Manual push removed - auto handled by createNotification
    // sendNotificationToUser(booking.userId, { ... });

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: BOOKING_STATUS.JOURNEY_STARTED
      });
      // Socket notification removed - createNotification already handles this
    }

    res.status(200).json({ success: true, message: 'Journey started', data: booking });
  } catch (error) {
    console.error('Start self job error:', error);
    res.status(500).json({ success: false, message: 'Failed to start job' });
  }
};

/**
 * Vendor Reached Location
 * Notify user to share OTP
 */
const vendorReachedLocation = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { reachedPhotos } = req.body;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query).select('+visitOtp');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.status !== BOOKING_STATUS.JOURNEY_STARTED) {
      return res.status(400).json({ success: false, message: 'Journey not started yet' });
    }

    if (reachedPhotos) {
      const { uploadBookingPhotos } = require('../../utils/bookingPhotoUpload');
      const uploadedUrls = await uploadBookingPhotos(reachedPhotos);
      await Booking.updateOne({ _id: booking._id }, { $set: { reachedPhotos: uploadedUrls } });
      booking.reachedPhotos = uploadedUrls;
    }

    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const skipCustomerOtp = isAdminNoOtpBooking(booking);

    // The verification OTP is generated here, the first time it's actually needed — Start
    // Journey (above) no longer generates or sends one, so this is the only OTP the customer
    // ever receives for this visit. `booking.visitOtp` is only ever non-empty here already if
    // this endpoint gets called twice for the same visit (e.g. a retry) — reuse it rather than
    // rotating the code the customer may have already been told.
    let otp = booking.visitOtp;
    if (!skipCustomerOtp && !otp) {
      otp = Math.floor(1000 + Math.random() * 9000).toString();
      await Booking.updateOne({ _id: booking._id }, { $set: { visitOtp: otp } });
      booking.visitOtp = otp;
    }

    // Notify user
    createNotification({
      userId: booking.userId,
      type: 'vendor_reached',
      title: 'Vendor has Reached!',
      message: skipCustomerOtp
        ? 'Vendor has reached your location.'
        : `Vendor has reached your location. Please share this OTP: ${otp}`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'vendor_reached',
        bookingId: booking._id.toString(),
        ...(skipCustomerOtp ? {} : { visitOtp: otp }),
        link: `/user/booking/${booking._id}`
      }
    });

    res.status(200).json({ success: true, message: 'User notified that vendor reached' });
  } catch (error) {
    console.error('Vendor reached location error:', error);
    res.status(500).json({ success: false, message: 'Failed to notify user' });
  }
};

/**
 * Verify Self Visit
 */
const verifySelfVisit = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { otp, location } = req.body;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query).select('+visitOtp');

    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.status !== BOOKING_STATUS.JOURNEY_STARTED) return res.status(400).json({ success: false, message: 'Journey not started' });

    // Admin-created bookings skip customer OTP. Otherwise only the real visit OTP is
    // accepted — no master/testing code like "1234".
    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    if (!isAdminNoOtpBooking(booking) && (!booking.visitOtp || otp !== booking.visitOtp)) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    const {
      isMultiVisitBooking,
      syncVisitOnVerified
    } = require('../../services/visitLifecycleService');

    booking.status = BOOKING_STATUS.VISITED;
    booking.visitedAt = new Date();
    booking.startedAt = new Date();
    booking.visitOtp = undefined;
    if (location) {
      booking.visitLocation = { ...location, verifiedAt: new Date() };
    }

    await booking.save();

    if (isMultiVisitBooking(booking)) {
      await syncVisitOnVerified(booking, location);
    }

    if (booking.isConsultation) {
      try {
        const PaintingConsultation = require('../../models/PaintingConsultation');
        await PaintingConsultation.findOneAndUpdate(
          { bookingId: booking._id },
          { status: 'INSPECTION_IN_PROGRESS' }
        );
      } catch (err) {
        console.error('[VerifySelfVisit] Failed to update PaintingConsultation status:', err);
      }
    }

    // Notify user asynchronously (do not block response)
    const { createNotification } = require('../notificationControllers/notificationController');
    createNotification({
      userId: booking.userId,
      type: 'visit_verified',
      title: 'Visit Verified',
      message: `The professional has arrived and verified the visit. Service is now in progress.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high', // Ensure high priority
      pushData: {
        type: 'visit_verified',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
      }
    });

    const io = req.app.get('io');
    if (io) {
      const visitedPayload = {
        bookingId: booking._id,
        status: BOOKING_STATUS.VISITED,
        message: 'Visit verified successful'
      };
      io.to(`user_${booking.userId}`).emit('booking_updated', visitedPayload);
      // Also to the vendor's own room — covers a second open tab/device; the primary page
      // itself is updated optimistically from this endpoint's HTTP response, not this event.
      io.to(`vendor_${vendorId}`).emit('booking_updated', visitedPayload);
    }

    res.status(200).json({ success: true, message: 'Visit verified', data: booking });
  } catch (error) {
    console.error('Verify self visit error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify visit' });
  }
};

/**
 * Complete Self Job & Generate Bill
 * ──────────────────────────────────
 * Revenue Model:
 *   Vendor → 70% of total service BASE (excl GST)
 *   Vendor → 10% of total parts BASE  (excl GST)
 *   GST    → 100% retained by company
 *
 * CRITICAL: Vendor earnings are NOT written to Booking.
 *           VendorBill is the single source of truth.
 *           Earnings are only credited to wallet AFTER payment.
 */
const completeSelfJob = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { workPhotos: rawWorkPhotos, workDoneDetails, billDetails } = req.body;
    // Uploaded to Cloudinary and swapped for their URLs here, once, before anything below stores
    // them — the client sends raw base64 (a single phone photo is a few MB, several of them push
    // a Booking document past 10MB), and saving that directly on the document was what made every
    // later fetch of that booking (admin panel, vendor list/detail) slow to the point of hanging.
    const workPhotos = rawWorkPhotos ? await require('../../utils/bookingPhotoUpload').uploadBookingPhotos(rawWorkPhotos) : rawWorkPhotos;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    // Painting site survey: the survey is done only once the customer has decided on the quotation
    // (accepted it, or declined it). Until then the vendor may still have to fix and resend it.
    if (booking.isConsultation && booking.consultationId) {
      const PaintingConsultation = require('../../models/PaintingConsultation');
      const consultation = await PaintingConsultation.findById(booking.consultationId).select('status').lean();
      if (consultation && !['QUOTE_ACCEPTED', 'QUOTE_DECLINED', 'COMPLETED'].includes(consultation.status)) {
        return res.status(409).json({
          success: false,
          code: 'QUOTE_NOT_ACCEPTED',
          message: consultation.status === 'QUOTE_GENERATED'
            ? 'The customer has not accepted the quotation yet. Survey Done unlocks once they accept it.'
            : 'Make and send the quotation first. Survey Done unlocks once the customer accepts it.'
        });
      }
    }

    // Revisits have no bill and no customer charge. They still keep both normal OTP checkpoints:
    // arrival above this stage, then this completion OTP after work photos are submitted.
    if (booking.bookingKind === 'revisit') {
      if (!['visited', 'in_progress', 'assigned', 'confirmed', 'accepted'].includes(booking.status)) {
        return res.status(400).json({ success: false, message: `Cannot complete revisit with status: ${booking.status}` });
      }
      if (workPhotos) booking.workPhotos = workPhotos;
      booking.workDoneDetails = typeof workDoneDetails === 'object' ? workDoneDetails : {};
      booking.finalAmount = 0;
      booking.userPayableAmount = 0;
      booking.totalAmount = 0;
      if (isWorkerRole) {
        booking.status = BOOKING_STATUS.WORK_DONE_SUBMITTED;
        booking.workDoneApprovalStatus = 'pending';
      } else {
        const completionOtp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
        booking.paymentOtp = completionOtp;
        booking.customerConfirmationOTP = completionOtp;
        booking.status = BOOKING_STATUS.WORK_DONE;
      }
      await booking.save();

      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        await createNotification({
          userId: booking.userId,
          type: 'work_done',
          title: isWorkerRole ? 'Revisit Work Submitted' : 'Confirm Revisit Completion',
          message: isWorkerRole
            ? `Work for revisit #${booking.bookingNumber} has been submitted for approval.`
            : `Revisit work is done. Your completion OTP is ${booking.customerConfirmationOTP}.`,
          relatedId: booking._id,
          relatedType: 'booking',
          priority: 'high',
          pushData: {
            type: 'work_done',
            bookingId: String(booking._id),
            ...(booking.customerConfirmationOTP ? { paymentOtp: booking.customerConfirmationOTP } : {}),
            link: `/user/booking/${booking._id}`
          }
        });
      } catch (error) {
        console.error('[Revisit] Work-done notification failed:', error);
      }
      const io = req.app.get('io');
      if (io) io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        customerConfirmationOTP: booking.customerConfirmationOTP,
        paymentOtp: booking.paymentOtp,
        bookingKind: 'revisit'
      });
      return res.status(200).json({
        success: true,
        message: isWorkerRole ? 'Revisit work submitted.' : 'Revisit work done. Verify the customer completion OTP.',
        data: { booking }
      });
    }

    // MINUTE_BASED job done by the vendor personally: the live service timer must have been run and
    // ended first — its extra time is what gets billed below. (Worker-done jobs have no timer UI.)
    const minuteTimerService = require('../../services/minuteTimerService');
    if (!isWorkerRole && !booking.workerId) {
      const timerBlock = await minuteTimerService.timerBlocksBilling(booking);
      if (timerBlock) return res.status(400).json({ success: false, message: timerBlock });
    }

    const visitLifecycle = require('../../services/visitLifecycleService');
    if (visitLifecycle.isMultiVisitBooking(booking)) {
      const currentVisit = await visitLifecycle.getCurrentVisit(booking);
      if (currentVisit && !visitLifecycle.isLastVisit(booking, currentVisit)) {
        try {
          // Only marks the on-site work as done — no earnings move and the visit does not
          // advance yet. That happens in cashCollectionController's confirmCashCollection /
          // verifyOnlinePayment once the vendor has actually collected payment for this visit,
          // via the same "Collect Payment" card a single-visit booking already shows at
          // status WORK_DONE.
          const result = await visitLifecycle.markIntermediateVisitWorkDone({
            booking,
            visit: currentVisit,
            workPhotos,
            workDoneDetails
          });

          const otpIssued = result.booking.customerConfirmationOTP;
          const { createNotification } = require('../notificationControllers/notificationController');
          createNotification({
            userId: booking.userId,
            type: 'work_done',
            title: `Visit ${currentVisit.visitNumber} Work Done`,
            message: otpIssued
              ? `Visit ${currentVisit.visitNumber} of ${booking.totalVisits} is done. Bill: ₹${result.amountDue}. Your verification OTP is ${otpIssued}. Please share this with the professional to complete.`
              : `Visit ${currentVisit.visitNumber} of ${booking.totalVisits} is done. Bill: ₹${result.amountDue}.`,
            relatedId: booking._id,
            relatedType: 'booking',
            priority: 'high',
            pushData: {
              type: 'work_done',
              bookingId: booking._id.toString(),
              visitNumber: currentVisit.visitNumber,
              ...(otpIssued ? { paymentOtp: otpIssued } : {}),
              link: `/user/booking/${booking._id}`
            }
          });

          const io = req.app.get('io');
          if (io) {
            const updatePayload = {
              bookingId: booking._id,
              status: result.booking.status,
              visitNumber: currentVisit.visitNumber,
              amountDue: result.amountDue,
              visitSummary: result.visitSummary,
              ...(otpIssued ? { customerConfirmationOTP: otpIssued, paymentOtp: otpIssued } : {})
            };
            io.to(`user_${booking.userId}`).emit('booking_updated', updatePayload);
            // Also to the completing vendor's own room — this is what ActiveJobs' cache-
            // invalidation listener (SocketContext → 'vendorJobsUpdated') is waiting on to drop
            // the job out of the list instead of leaving the stale cached entry visible until
            // the next unrelated refresh happens to occur.
            io.to(`vendor_${vendorId}`).emit('booking_updated', updatePayload);
          }

          return res.status(200).json({
            success: true,
            message: `Visit ${currentVisit.visitNumber} work marked done. Collect ₹${result.amountDue} to proceed.`,
            data: {
              booking: result.booking,
              visitSummary: result.visitSummary,
              amountDue: result.amountDue,
              awaitingVisitPayment: true
            }
          });
        } catch (visitErr) {
          return res.status(visitErr.statusCode || 400).json({
            success: false,
            message: visitErr.message || 'Failed to complete visit'
          });
        }
      }
    }

    // Status guard — allow work_done for idempotent re-trigger (e.g. vendor clicks again after partial failure)
    const alreadyDone = booking.status === BOOKING_STATUS.WORK_DONE;
    if (!alreadyDone && booking.status !== BOOKING_STATUS.VISITED && booking.status !== BOOKING_STATUS.IN_PROGRESS) {
      return res.status(400).json({ success: false, message: 'Cannot complete from current status' });
    }

    // Prevent duplicate bills - UPDATE: If bill exists (e.g. from Add-on modal), use it instead of failing!
    const VendorBill = require('../../models/VendorBill');
    let bill = await VendorBill.findOne({ bookingId: booking._id });
    let grandTotal;
    let allServices = [];
    let billParts = [];

    if (!bill) {
      // ── Fetch Settings & Vendor (frozen snapshot for this bill) ──
      const Settings = require('../../models/Settings');
      const Vendor = require('../../models/Vendor');
      const settings = await Settings.findOne({ type: 'global' });
      const actualVendorId = isWorkerRole ? booking.vendorId : vendorId;
      const vendor = await Vendor.findById(actualVendorId).select('commissionRate level vendorType');

      // Dynamic split based on vendor performance
      // If it's a cash job, we calculate commission now to add to DUES.
      // If it's an online job, we credit GROSS (100%) and deduct at withdrawal as requested.
      const isOnlineJob = booking.paymentMethod === 'online' || booking.paymentMethod === 'Qr online';

      // Get Dynamic Commission from Settings based on Vendor Level (DISABLED: Commission removed)
      const dynamicCommission = 0;

      const serviceSplitPct = settings?.servicePayoutPercentage ?? 70;
      const partsSplitPct = settings?.partsPayoutPercentage ?? 10;
      const serviceGstPct = settings?.serviceGstPercentage ?? 18;
      const partsGstPct = 0;

      // ═══════════════════════════════════════════
      // STEP 1: BUILD LINE ITEMS
      // ═══════════════════════════════════════════

      // -- Original booking service (from basePrice) --
      const isPlanBooking = booking.paymentMethod === 'plan_benefit';
      const basePriceRaw = Number(booking.basePrice) || 0;
      const originalGST = isPlanBooking ? 0 : (booking.tax > 0 ? parseFloat(booking.tax.toFixed(2)) : parseFloat((basePriceRaw * (serviceGstPct / 100)).toFixed(2)));
      const originalBase = isPlanBooking ? 0 : (booking.tax > 0 ? basePriceRaw : parseFloat((basePriceRaw - originalGST).toFixed(2)));

      // -- Vendor-added services --
      // -- Vendor-added services --
      const incomingServices = (billDetails?.services && Array.isArray(billDetails.services) && billDetails.services.length > 0)
        ? billDetails.services
        : (booking.extraCharges && Array.isArray(booking.extraCharges) && booking.extraCharges.length > 0
            ? booking.extraCharges.filter(c => c.type !== 'part')
            : []);
      const billServices = incomingServices.map(svc => {
        const price = Number(svc.price) || 0;
        const qty = Number(svc.quantity || svc.qty) || 1;
        const base = price * qty;
        const gst = parseFloat(((base * serviceGstPct) / 100).toFixed(2));
        return {
          catalogId: svc.catalogId || undefined,
          name: svc.name || svc.title || 'Service',
          price,
          gstPercentage: serviceGstPct,
          quantity: qty,
          gstAmount: gst,
          total: parseFloat((base + gst).toFixed(2)),
          isOriginal: false
        };
      });

      // -- Parts --
      const incomingParts = (billDetails?.parts && Array.isArray(billDetails.parts) && billDetails.parts.length > 0)
        ? billDetails.parts
        : (booking.extraCharges && Array.isArray(booking.extraCharges) && booking.extraCharges.length > 0
            ? booking.extraCharges.filter(c => c.type === 'part')
            : []);
      billParts = incomingParts.map(part => {
        const price = Number(part.price) || 0;
        const qty = Number(part.quantity || part.qty) || 1;
        const base = price * qty;
        return {
          catalogId: part.catalogId || undefined,
          name: part.name || part.title || 'Part',
          price,
          gstPercentage: 0,
          quantity: qty,
          gstAmount: 0,
          total: parseFloat(base.toFixed(2))
        };
      });

      // ═══════════════════════════════════════════
      // STEP 2: CALCULATE BASE TOTALS
      // ═══════════════════════════════════════════

      const vendorServiceBase = billServices.reduce((s, sv) => s + (sv.price * sv.quantity), 0);
      const totalServiceBase = parseFloat((originalBase + vendorServiceBase).toFixed(2));
      const totalPartsBase = parseFloat(billParts.reduce((s, p) => s + (p.price * p.quantity), 0).toFixed(2));

      // ═══════════════════════════════════════════
      // STEP 3: CALCULATE GST TOTALS
      // ═══════════════════════════════════════════

      const vendorServiceGST = parseFloat(billServices.reduce((s, sv) => s + sv.gstAmount, 0).toFixed(2));
      const partsGST = 0;
      const totalGST = parseFloat((originalGST + vendorServiceGST).toFixed(2));

      // ═══════════════════════════════════════════
      // STEP 4: FINAL BILL (what user pays)
      // ═══════════════════════════════════════════

      const visitingCharges = Number(booking.visitingCharges) || 0;
      const instantMarkup = booking.bookingType === 'instant' ? (parseFloat(booking.instantMarkupCharged) || 0) : 0;
      // Category-wise minimum-cart charge (see STEP 5 below, where the vendor's/admin's share of
      // it is split into vendorServiceEarning) was being computed into the payout split but never
      // actually added to what the customer is billed — grandTotal silently dropped it entirely.
      const minCartCharge = Number(booking.minCartServiceCharge) || 0;
      grandTotal = parseFloat((totalServiceBase + totalPartsBase + totalGST + visitingCharges + instantMarkup + minCartCharge).toFixed(2));

      // ═══════════════════════════════════════════
      // STEP 5: REVENUE SPLIT (internal only)
      // ═══════════════════════════════════════════
      // Lines of several DIFFERENT services: each priced on its own service (utils/bookingPayout.js).
      // null for a single-service booking — the logic below is unchanged.
      const { resolveMultiServicePayout } = require('../../utils/bookingPayout');
      const multiServicePayout = await resolveMultiServicePayout(booking, { splitPct: serviceSplitPct, gstPct: serviceGstPct });

      let packageVendorPayout = 0;
      try {
        const Service = require('../../models/Service');
        const serviceDoc = multiServicePayout ? null : await Service.findById(booking.serviceId);
        if (serviceDoc && serviceDoc.packages && serviceDoc.packages.length > 0 && booking.bookedItems && booking.bookedItems.length > 0) {
          for (const bookedItem of booking.bookedItems) {
            const bookedTitle = bookedItem.card?.title;
            const qty = Number(bookedItem.quantity) || 1;
            if (bookedTitle) {
              // Exact match first, across every package, before ever falling back to loose
              // substring containment — a single OR'd predicate let a shorter plan title that
              // happens to be a substring of a longer one (e.g. "Basic" inside "Basic Plus") win
              // whenever it came first in the array, regardless of which plan was actually booked.
              const matchingPackage = serviceDoc.packages.find(pkg => pkg.title === bookedTitle)
                || serviceDoc.packages.find(pkg => bookedTitle.endsWith(` - ${pkg.title}`))
                || serviceDoc.packages.find(pkg =>
                  bookedTitle.includes(pkg.title) ||
                  pkg.title.includes(bookedTitle)
                );
              if (matchingPackage && matchingPackage.vendorPayout > 0) {
                packageVendorPayout += matchingPackage.vendorPayout * qty;
              }
            }
          }
        }
      } catch (err) {
        console.error('Error finding package vendor payout:', err);
      }

      const PricingConfig = require('../../models/PricingConfig');
      let pricing = null;
      let totalVendorPayoutBaseFromPricing = 0;
      if (multiServicePayout) {
        pricing = multiServicePayout.pricing;
        totalVendorPayoutBaseFromPricing = multiServicePayout.totalPayoutBase;
      } else if (packageVendorPayout === 0 && booking.serviceId) {
        const pricings = await PricingConfig.find({ serviceId: booking.serviceId });
        // Zone/variant-aware selection (pricingResolver.js) — this used to match only by
        // cityId/brandId with no variantId or zoneId check at all, so a service with several
        // priced variants could settle the completed job against WHICHEVER row came first for
        // that city/brand, not the variant actually booked and accepted. It then resolved a
        // SINGLE row for the whole booking, so a booking bundling multiple DIFFERENT
        // services/variants together (booking.bookedItems with more than one distinct variant)
        // only ever paid the vendor for whichever one that single row matched — the other
        // service's payout silently became extra admin margin. resolveTotalVendorPayoutBase sums
        // every distinct booked variant's own row (same per-variant summing
        // commissionService.js#processBookingCompletion already does), and falls back to the old
        // single-row-by-quantity behavior for a plain single-service booking.
        const { resolveTotalVendorPayoutBase } = require('../../utils/pricingResolver');
        const resolved = resolveTotalVendorPayoutBase(pricings, booking);
        pricing = resolved.pricing;
        totalVendorPayoutBaseFromPricing = resolved.totalPayoutBase;
      }

      let basePayout = 0;
      if (multiServicePayout) {
        basePayout = multiServicePayout.totalPayoutBase;
      } else if (packageVendorPayout > 0) {
        basePayout = packageVendorPayout;
      } else if (pricing) {
        basePayout = totalVendorPayoutBaseFromPricing;
      } else {
        basePayout = parseFloat((originalBase * (serviceSplitPct / 100)).toFixed(2));
      }

      // Add extra services vendor earnings base payouts
      let extraServicesBase = 0;
      const VendorServiceCatalog = require('../../models/VendorServiceCatalog');
      if (incomingServices && Array.isArray(incomingServices)) {
        for (const item of incomingServices) {
          let catalogItem = null;
          let itemPricing = null;
          if (item.catalogId) {
            catalogItem = await VendorServiceCatalog.findById(item.catalogId);
            if (!catalogItem) {
              // item.catalogId isn't a VendorServiceCatalog entry — it's a real Service._id (vendor
              // picked this add-on from the customer-facing catalog, e.g. the "Services" tab of the
              // Add Services modal). Resolve its own Pricing Matrix row the same zone/variant-aware
              // way the original service was resolved just above, instead of the old cityId/brandId-
              // only match, which could pick the wrong row for a zone/variant-priced service.
              const pricings = await PricingConfig.find({ serviceId: item.catalogId });
              const { resolvePricingRow: resolveAddonPricingRow } = require('../../utils/pricingResolver');
              // Match THIS add-on's own variant (same as vendorBillController's add-on path) —
              // passing the booking as-is matched the customer's original variant instead.
              const matchTarget = item.variantId
                ? { zoneId: booking.zoneId, brandId: booking.brandId, bookedItems: [{ selectedVariants: [{ variantId: item.variantId, quantity: 1 }] }] }
                : booking;
              itemPricing = resolveAddonPricingRow(pricings, matchTarget);
            }
          }
          const qty = Number(item.quantity) || 1;
          if (catalogItem && catalogItem.vendorPayoutBase !== undefined && catalogItem.vendorPayoutBase > 0) {
            extraServicesBase += catalogItem.vendorPayoutBase * qty;
          } else if (itemPricing && itemPricing.vendorPayoutBase !== undefined && itemPricing.vendorPayoutBase !== null) {
            extraServicesBase += itemPricing.vendorPayoutBase * qty;
          } else {
            const unitPrice = catalogItem ? catalogItem.price : (Number(item.price) || 0);
            extraServicesBase += parseFloat(((unitPrice * qty) * (serviceSplitPct / 100)).toFixed(2));
          }
        }
      }
      basePayout = parseFloat((basePayout + extraServicesBase).toFixed(2));

      // Retrieve vendor level
      const vendorDoc = await Vendor.findById(vendorId);
      const currentLevel = vendorDoc ? String(vendorDoc.currentLevel || '').toUpperCase() : 'L3';

      // Payout configuration
      const platformCommPct = pricing ? (pricing.platformCommission ?? 0) : 0;
      let levelCommPct = 20; // default L3
      if (currentLevel === 'L1') levelCommPct = pricing ? (pricing.l1Commission ?? 10) : 10;
      else if (currentLevel === 'L2') levelCommPct = pricing ? (pricing.l2Commission ?? 15) : 15;
      else if (currentLevel === 'L3') levelCommPct = pricing ? (pricing.l3Commission ?? 20) : 20;

      // Vendor's own SGST/CGST is driven by their registration type (Settings.vendorTaxRatesByType
      // — registered/unregistered/composite), not the legacy per-service
      // PricingConfig.vendorSgstPercentage/vendorCgstPercentage (that field is now display-only,
      // see Settings.js) — same source processBookingCompletion's price-matrix branch already
      // uses, so a vendor's actual tax now depends on their registration type everywhere,
      // consistently, instead of only in some payout paths.
      const { getVendorTaxPercents, applyVendorDeductions, sumDeductions, splitMarginGst } = require('../../services/commissionService');
      const { sgstPct, cgstPct } = getVendorTaxPercents(vendor?.vendorType, settings);
      const rates = { sgstPct, cgstPct, platformCommPct, levelCommPct };

      let vendorInstantMarkupShare = 0;
      if (booking.bookingType === 'instant') {
        vendorInstantMarkupShare = settings?.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
      }

      // Identical pipeline for both bases — the instant share is now taxed and commissioned
      // exactly like the service payout base, instead of being added raw and untaxed.
      const serviceDeductions = applyVendorDeductions(basePayout, rates);
      const instantDeductions = applyVendorDeductions(vendorInstantMarkupShare, rates);
      const vendorTotals = sumDeductions(serviceDeductions, instantDeductions);

      vendorServiceEarning = vendorTotals.net;

      // Parts earnings: Add vendorPayoutBase directly from catalog
      let calculatedPartsEarning = 0;
      try {
        const VendorPartsCatalog = require('../../models/VendorPartsCatalog');
        if (billParts && billParts.length > 0) {
          for (const p of billParts) {
            if (p.catalogId) {
              const catalogItem = await VendorPartsCatalog.findById(p.catalogId);
              if (catalogItem && catalogItem.vendorPayoutBase !== undefined && catalogItem.vendorPayoutBase !== null) {
                calculatedPartsEarning += catalogItem.vendorPayoutBase * (p.quantity || 1);
              } else {
                calculatedPartsEarning += (p.price * (p.quantity || 1)) * (partsSplitPct / 100);
              }
            } else {
              calculatedPartsEarning += (p.price * (p.quantity || 1)) * (partsSplitPct / 100);
            }
          }
        }
      } catch (partsErr) {
        console.error('Error calculating parts vendor earning:', partsErr);
        calculatedPartsEarning = parseFloat((totalPartsBase * (partsSplitPct / 100)).toFixed(2));
      }
      const vendorPartsEarning = parseFloat(calculatedPartsEarning.toFixed(2));

      // Category-wise minimum-cart service charge (Booking.minCartServiceCharge), split between
      // admin and vendor per the category's configured shares (snapshotted onto the booking at
      // creation) and taxed — admin's share gets platform GST, vendor's share gets the same full
      // cascade (SGST+CGST+platform commission+level commission) as every other payout component.
      // Added on top of the ordinary service/parts earnings computed above, never in place of them.
      let serviceChargeBreakdown = null;
      if (booking.minCartServiceCharge > 0) {
        const { calculateServiceChargeSplit } = require('../../utils/minCartPricing');
        serviceChargeBreakdown = calculateServiceChargeSplit({
          adminShareConfigured: booking.minCartServiceChargeAdminShare,
          vendorShareConfigured: booking.minCartServiceChargeVendorShare,
          vendorType: vendor?.vendorType,
          settings,
          platformCommPct,
          levelCommPct
        });
        vendorServiceEarning = parseFloat((vendorServiceEarning + serviceChargeBreakdown.vendorNet).toFixed(2));
      }

      const vendorTotalEarning = parseFloat((vendorServiceEarning + vendorPartsEarning).toFixed(2));
      const companyRevenue = parseFloat((grandTotal - vendorTotalEarning).toFixed(2));

      // Admin's own margin — same pattern as processBookingCompletion's price-matrix branch
      // (commissionService.js): customer-facing service+instant gross minus the vendor's GROSS
      // bases, before the vendor-side sgst/cgst/commission deductions above (those are the
      // vendor's own liability, not platform revenue subject to this GST). Folds in the min-cart
      // charge's admin share too, so this is one complete admin-margin figure for the booking —
      // previously never computed at all for self-job bills, which forced a hardcoded-18%-of-
      // companyRevenue fallback downstream (see commissionService.js processBookingCompletion).
      const gstPctForMargin = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
      const gstIncludedForMargin = pricing ? (pricing.gstIncluded !== false) : true;
      const serviceMarginGross = Math.max(0, parseFloat(
        ((totalServiceBase + originalGST + vendorServiceGST + instantMarkup) - basePayout - vendorInstantMarkupShare).toFixed(2)
      ));
      const { gst: serviceMarginGst, net: serviceMarginNet } = splitMarginGst(serviceMarginGross, gstPctForMargin, gstIncludedForMargin);
      // Full vendor-side sgst/cgst/platform/level-commission totals, summed across service+instant
      // AND the min-cart charge's vendor share, for the admin-facing breakdown persisted below.
      const vendorServiceSgst = parseFloat((vendorTotals.sgst + (serviceChargeBreakdown?.vendorSgst || 0)).toFixed(2));
      const vendorServiceCgst = parseFloat((vendorTotals.cgst + (serviceChargeBreakdown?.vendorCgst || 0)).toFixed(2));
      const platformCommissionAmount = parseFloat((vendorTotals.platformCommission + (serviceChargeBreakdown?.vendorPlatformCommission || 0)).toFixed(2));
      const levelCommissionAmount = parseFloat((vendorTotals.levelCommission + (serviceChargeBreakdown?.vendorLevelCommission || 0)).toFixed(2));

      // Platform + level commission withheld from the vendor is admin revenue too — folded into
      // admin's margin with the same inclusive GST (see foldCommissionIntoMargin).
      const { foldCommissionIntoMargin } = require('../../utils/vendorBillSettlement');
      const commissionTotal = platformCommissionAmount + levelCommissionAmount;
      const foldedService = foldCommissionIntoMargin(
        { gross: serviceMarginGross, gst: serviceMarginGst, net: serviceMarginNet },
        commissionTotal, gstPctForMargin, gstIncludedForMargin
      );
      const adminMarginGross = parseFloat((foldedService.gross + (serviceChargeBreakdown?.adminShareConfigured || 0)).toFixed(2));
      const adminMarginGst = parseFloat((foldedService.gst + (serviceChargeBreakdown?.adminGst || 0)).toFixed(2));
      const adminMarginNet = parseFloat((foldedService.net + (serviceChargeBreakdown?.adminNet || 0)).toFixed(2));

      // Same rich, admin-facing money trail processBookingCompletion's price-matrix branch
      // writes (buildTaxBreakdown) — this self-job path computed every one of these figures
      // above already, but only ever persisted the min-cart `serviceCharge` sub-object, never the
      // top-level vendor/admin/rates shape. The admin Booking Details page's Tax & Commission
      // Breakdown panel hard-requires `breakdown.vendor` and `breakdown.admin` to render at all
      // (`if (!breakdown.vendor || !breakdown.admin) return null`) — so for every booking
      // completed through THIS function (self-job/worker-completed, the path most real bookings
      // actually take), that panel silently rendered nothing at all, even though the underlying
      // math and the real VendorBill payout figures were already correct.
      const { buildTaxBreakdown } = require('../../services/commissionService');
      const taxBreakdown = buildTaxBreakdown({
        source: 'self_job',
        isInstant: booking.bookingType === 'instant',
        rates: { ...rates, gstPct: gstPctForMargin, gstIncluded: gstIncludedForMargin },
        vendorLevel: currentLevel,
        service: serviceDeductions,
        instant: instantDeductions,
        partsPayout: vendorPartsEarning,
        adminMarginGross: foldedService.gross,
        adminMarginGst: foldedService.gst,
        adminMarginNet: foldedService.net,
        instantMarkupTotal: instantMarkup
      });
      if (serviceChargeBreakdown) {
        taxBreakdown.serviceCharge = serviceChargeBreakdown;
        // the vendor's share of the minimum-cart charge pays SGST / CGST too: it was only in the bill, not in this breakdown,
        // so the breakdown under-reported the vendor's tax (and net payout) on every booking that had such a charge
        const scTax = parseFloat(((serviceChargeBreakdown.vendorSgst || 0) + (serviceChargeBreakdown.vendorCgst || 0)).toFixed(2));
        taxBreakdown.vendor.taxPaid = parseFloat(((taxBreakdown.vendor.taxPaid || 0) + scTax).toFixed(2));
        taxBreakdown.vendor.netPayout = parseFloat(((taxBreakdown.vendor.netPayout || 0) + (serviceChargeBreakdown.vendorNet || 0)).toFixed(2));
        taxBreakdown.admin.taxCollectedFromVendor = parseFloat(((taxBreakdown.admin.taxCollectedFromVendor || 0) + scTax).toFixed(2));
        taxBreakdown.totalTax = parseFloat(((taxBreakdown.totalTax || 0) + scTax).toFixed(2));
      }
      booking.taxBreakdown = taxBreakdown;
      booking.markModified('taxBreakdown');

      // ═══════════════════════════════════════════
      // STEP 6: PERSIST BILL
      // ═══════════════════════════════════════════

      const originalServiceQuantity = (Array.isArray(booking.bookedItems) && booking.bookedItems.length > 0)
        ? booking.bookedItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0) || 1
        : (Number(booking.quantity) || 1);

      // Include original service as line item for completeness
      allServices = [
        {
          name: booking.serviceName || 'Original Service',
          price: originalBase,
          gstPercentage: serviceGstPct,
          quantity: originalServiceQuantity,
          gstAmount: originalGST,
          total: parseFloat((originalBase + originalGST).toFixed(2)),
          isOriginal: true
        },
        ...billServices
      ];

      bill = await VendorBill.create({
        bookingId: booking._id,
        vendorId,

        // Line items
        services: allServices,
        parts: billParts,

        // Base totals
        originalServiceBase: originalBase,
        vendorServiceBase,
        totalServiceBase,
        totalPartsBase,
        visitingCharges,

        // GST totals
        originalGST,
        vendorServiceGST,
        partsGST,
        totalGST,

        // Bill total
        grandTotal,

        // Payout config snapshot
        payoutConfig: {
          serviceSplitPercentage: serviceSplitPct,
          partsSplitPercentage: partsSplitPct,
          serviceGstPercentage: serviceGstPct,
          partsGstPercentage: partsGstPct
        },

        // Revenue split
        vendorServiceEarning,
        vendorPartsEarning,
        vendorTotalEarning,
        companyRevenue,

        // Admin-facing tax/commission breakdown (see 4.5 in VendorBill schema) — previously left
        // at their schema default of 0 for every self-job bill.
        vendorServiceSgst,
        vendorServiceCgst,
        platformCommissionAmount,
        levelCommissionAmount,
        adminMarginGross,
        adminMarginGst,
        adminMarginNet,
        adminMarginIncludesCommission: true,

        status: 'generated',
        generatedAt: new Date()
      });
    } else {
      grandTotal = bill.grandTotal;
      allServices = bill.services || [];
      billParts = bill.parts || [];
      // Also extract totals for the response (declared in else scope via the bill object)
      bill.status = 'generated';
      bill.generatedAt = new Date();
      await bill.save();
    }

    // MINUTE_BASED: bill the timer's extra time (no-op for every other booking, and when the job
    // finished within the booked minutes). Done here — after the bill exists, however it was
    // created — so grandTotal below already includes it and the customer is asked to pay it in the
    // ordinary payment step (cash, or online for a prepaid booking).
    const timerFold = await minuteTimerService.foldTimerExtraIntoBill(bill, booking);
    if (timerFold.folded) {
      grandTotal = bill.grandTotal;
      allServices = bill.services || [];
    }
    if (booking.minuteTimer?.endedAt && booking.minuteTimer.extraCharge > 0 && !booking.minuteTimer.billed) {
      booking.minuteTimer.billed = true;
      booking.markModified('minuteTimer');
    }

    // Extract totals for response (from either new or existing bill)
    const totalGST = bill.totalGST ?? 0;
    const totalServiceBase = bill.totalServiceBase ?? 0;
    const totalPartsBase = bill.totalPartsBase ?? 0;

    // Promo/voucher/loyalty are platform-funded marketing expense — same rule
    // processBookingCompletion (commissionService.js) already enforces for the price-matrix
    // path ("so they can only ever reduce the platform's own profit, never vendor earnings"),
    // applied HERE too so a self-job-completed booking (the path most real bookings actually
    // take) isn't silently skipped — booking.platformCommission/platformProfit were never set at
    // all on this path before, so the admin Booking Details "Platform Profit" panel (which reads
    // exactly these two fields) rendered ₹0 for every discounted self-job booking, as if the
    // discount had wiped out admin's entire margin rather than just reduced it.
    // bill.adminMarginNet works for both branches above (freshly computed and persisted just now,
    // or already sitting on a bill createOrUpdateBill built earlier) — the vendor's own payout
    // never enters this calculation at all, since it was computed from the fixed
    // pricing.vendorPayoutBase, never from anything discount-aware.
    const adminMarginNetForProfit = Number(bill.adminMarginNet) || 0;
    const promoDiscountAmount = Number(booking.promoDiscountAmount) || 0;
    const voucherDiscountAmount = Number(booking.voucherDiscountAmount) || 0;
    const loyaltyDiscountAmount = Number(booking.loyaltyDiscountAmount) || 0;
    booking.platformCommission = adminMarginNetForProfit;
    booking.platformProfit = parseFloat(
      (adminMarginNetForProfit - promoDiscountAmount - voucherDiscountAmount - loyaltyDiscountAmount).toFixed(2)
    );

    // grandTotal (fresh or reused from an existing bill) is a GROSS figure — same base
    // VendorBill/vendor-payout/admin-margin accounting uses, with none of the discounts already
    // applied to the ORIGINAL booking (promo/voucher/loyalty, and wallet balance auto-applied at
    // checkout — all subtracted from finalAmount back in createBooking, never from basePrice).
    // Assigning grandTotal straight to finalAmount/userPayableAmount below, as this used to,
    // silently discarded all of that at job-completion time — a customer who'd already paid part
    // of the booking via wallet (or had a promo/voucher/loyalty discount) was shown, and could be
    // asked to pay, the FULL undiscounted total, as if none of it had been paid. Same fix as
    // vendorBillController.js#createOrUpdateBill's addon flow, applied here too since this path
    // reassigns finalAmount independently of that one.
    const priorReductions = promoDiscountAmount + voucherDiscountAmount + loyaltyDiscountAmount
      + (Number(booking.walletAmountApplied) || 0);
    // The admin-imposed penalty (Booking.penalty) is owed on top of the service bill — grandTotal
    // is the service/parts total only and never contained it, so add it back or the customer
    // would silently stop being asked for it the moment the bill is generated.
    const penaltyOwed = Number(booking.penalty) || 0;
    const customerPayable = Math.max(0, parseFloat((grandTotal + penaltyOwed - priorReductions).toFixed(2)));

    // ═══════════════════════════════════════════
    // STEP 7: UPDATE BOOKING (no earnings!)
    // ═══════════════════════════════════════════

    const { createNotification } = require('../notificationControllers/notificationController');

    if (isWorkerRole) {
      booking.status = BOOKING_STATUS.WORK_DONE_SUBMITTED;
      booking.workDoneApprovalStatus = 'pending';
      booking.workDoneRejectionReason = null;
      if (workPhotos) booking.workPhotos = workPhotos;
      booking.finalAmount = customerPayable;
      booking.userPayableAmount = customerPayable;
      booking.vendorBillId = bill._id;
      booking.vendorShare = bill.vendorTotalEarning !== undefined ? bill.vendorTotalEarning : vendorTotalEarning;
      booking.adminCommission = bill.companyRevenue !== undefined ? bill.companyRevenue : companyRevenue;

      booking.workDoneDetails = {
        ...(typeof workDoneDetails === 'object' ? workDoneDetails : {}),
        billId: bill._id.toString(),
        items: [
          ...allServices.map(s => ({ title: s.name, qty: s.quantity, price: s.total })),
          ...billParts.map(p => ({ title: p.name, qty: p.quantity, price: p.total }))
        ]
      };
      booking.markModified('workDoneDetails');
      await booking.save();

      // No vendor approve/reject step: the work is approved the moment the worker submits it
      // (customer gets the bill / OTP, worker is told). Failure here must not lose the submission.
      try {
        await applyWorkApproval(booking, req.app.get('io'));
      } catch (approveErr) {
        console.error('[WorkerWorkDone] Auto-approval failed:', approveErr);
      }

      // Tell the vendor (information only)
      createNotification({
        userId: booking.vendorId,
        type: 'work_done_submitted',
        title: 'Worker finished the work',
        message: `Worker ${req.user.name || 'Worker'} finished booking ${booking.bookingNumber}. It was approved automatically.`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high',
        pushData: {
          type: 'work_done_submitted',
          bookingId: booking._id.toString(),
          link: `/vendor/booking/${booking._id}`
        }
      });

      // Emit socket event to vendor to trigger alert and sound
      const io = req.app.get('io');
      if (io) {
        io.to(`vendor_${booking.vendorId}`).emit('work_done_submitted', {
          bookingId: booking._id,
          status: booking.status,
          message: 'Worker finished the work (approved automatically)',
          sound: 'alert'
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Work submitted and approved successfully',
        data: {
          booking,
          bill: {
            id: bill._id,
            grandTotal,
            totalGST,
            totalServiceBase,
            totalPartsBase
          }
        }
      });
    }

    booking.finalAmount = customerPayable;
    booking.userPayableAmount = customerPayable; // Ensure consistency
    booking.vendorBillId = bill._id;
    booking.vendorShare = bill.vendorTotalEarning !== undefined ? bill.vendorTotalEarning : vendorTotalEarning;
    booking.adminCommission = bill.companyRevenue !== undefined ? bill.companyRevenue : companyRevenue;

    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const skipCustomerOtp = isAdminNoOtpBooking(booking);
    // A completion OTP exists to let the customer confirm CASH actually changed hands — it has
    // nothing to verify when the customer already paid online, or when admin created the booking.
    // paymentMethod alone is NOT proof of payment — a customer who *selected* online but hasn't
    // actually paid yet still has paymentMethod: 'online' with paymentStatus still 'pending'.
    // Checking the method instead of the actual status here used to silently skip the OTP for an
    // unpaid booking, and — once completeSelfJob started auto-finalizing on this same flag — was
    // wrongly marking booking as COMPLETED (and firing the review prompt) before the customer had
    // paid or the vendor had collected anything at all.
    const alreadyPaidOnline = ['success', 'completed'].includes(booking.paymentStatus);

    // Reached (arrival, visitOtp) and Work Done are the only two OTP checkpoints in the flow —
    // the code generated here is the SAME one the vendor later enters (BookingDetails.jsx opens
    // the OTP entry immediately after Work Done succeeds), so "Collect Cash" never has to ask for
    // its own separately.
    let payOtp;
    if (skipCustomerOtp || alreadyPaidOnline) {
      booking.paymentOtp = undefined;
      booking.customerConfirmationOTP = undefined;
    } else {
      payOtp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
      booking.paymentOtp = payOtp;
      // The customer's live OTP popup (BookingDetails.jsx) only ever keys off
      // customerConfirmationOTP, never paymentOtp — this used to only get set later, when the
      // vendor clicked "Collect Cash" a second time. Setting it here too means the popup is
      // ready to fire the moment Work Done actually generates the code, instead of the customer
      // only finding the OTP buried in their notification list until the vendor took a second
      // action.
      booking.customerConfirmationOTP = payOtp;
    }

    // An already-paid booking has no cash to collect and no OTP to verify — there is nothing left
    // for the vendor to do, so it should finish right here. Previously this always stopped at
    // WORK_DONE and waited for a "collect cash" action that, for an online-paid booking, the UI
    // correctly never shows (canCollectCash() hides it once paymentStatus is 'success') — so the
    // booking just sat there forever with the customer's "Finalizing Bill" spinner spinning and
    // no vendor-side button able to move it forward.
    //
    // BUG-015 fix: skipCustomerOtp (admin-created "self" bookings, paymentMethod 'pay_at_home')
    // used to be lumped in with alreadyPaidOnline here — but skipping the customer OTP prompt is
    // NOT the same as having actually been paid. That sent admin-created cash bookings straight to
    // COMPLETED (and triggered processBookingCompletion, which stamps paymentStatus 'completed')
    // the instant the completion photo was uploaded, with no cash/online payment ever collected —
    // and once paymentStatus was 'completed', canCollectCash() permanently hid the "Collect Cash"
    // button, so there was no way back to ever record the payment. Only alreadyPaidOnline should
    // auto-finalize here; admin-no-otp-but-unpaid bookings must still stop at WORK_DONE so the
    // existing Collect Cash flow (confirmCashCollection, which already skips the OTP step for
    // isAdminNoOtpBooking) is what actually finalizes them.
    if (alreadyPaidOnline) {
      booking.status = BOOKING_STATUS.COMPLETED;
      booking.completedAt = new Date();
      // Unlike the cash-payment branch (collectSelfCash sets bill.status='paid' once the
      // customer's cash-collection OTP is verified), this branch has no later step that ever
      // touches the bill again — it was left sitting at 'generated' forever. Admin Revenue's
      // entity==='admin' view (adminTransactionController.js) only ever looks at
      // VendorBill.find({..., status: 'paid'}) to build its commission/GST rows, so every
      // online-paid (or admin no-OTP) booking's revenue was silently invisible there — Admin
      // Revenue only ever showed cash-collected bookings. There is no cash to collect and
      // nothing left to verify on this path, so the bill is genuinely settled the moment the
      // booking completes here — mark it paid now instead of leaving it stuck.
      bill.status = 'paid';
      bill.paidAt = new Date();
      await bill.save();
    } else {
      booking.status = BOOKING_STATUS.WORK_DONE;
    }

    if (workPhotos) booking.workPhotos = workPhotos;

    // Store bill summary in workDoneDetails for frontend display
    booking.workDoneDetails = {
      ...(typeof workDoneDetails === 'object' ? workDoneDetails : {}),
      billId: bill._id.toString(),
      items: [
        ...allServices.map(s => ({ title: s.name, qty: s.quantity, price: s.total })),
        ...billParts.map(p => ({ title: p.name, qty: p.quantity, price: p.total }))
      ]
    };
    booking.markModified('workDoneDetails');

    await booking.save();

    if (alreadyPaidOnline) {
      const { processBookingCompletion } = require('../../services/commissionService');
      processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

      // This branch marks the booking COMPLETED right here — unlike the cash-payment branch
      // above, there is no later collectSelfCash call to release the vendor's ON_JOB/BUSY state
      // (see that function's own `Vendor.updateWorkStatus` call). Without this, a vendor whose
      // job finished through this exact path (paid online, or an admin no-OTP booking) stayed
      // permanently marked `availability: 'ON_JOB'` / `availabilityStatus: 'BUSY'` even with zero
      // actually-active bookings — silently excluded from every future zone/category broadcast
      // (`_buildVendorQuery` in locationService.js hard-requires `availability: 'AVAILABLE'`)
      // until something else happened to touch their record. For a self-job vendor this is their
      // own account; for a worker-completed job it's the worker's vendor account that was ever
      // marked busy in the first place.
      try {
        const Vendor = require('../../models/Vendor');
        await Vendor.updateWorkStatus(isWorkerRole ? booking.vendorId : vendorId);
      } catch (workStatusErr) {
        console.error('[completeSelfJob] Failed to refresh vendor work status after online-paid completion:', workStatusErr);
      }

      // Same gap as bill.status above, one level up: the daily PlatformEarning tally (what Admin
      // Revenue's own stats CARDS — Total Revenue/Commission/Net Income — sum, as opposed to the
      // per-booking transaction rows below them) is only ever updated by recordBookingEarning,
      // which cashCollectionController.js/paymentController.js call on their own completion
      // paths — never this one. Every booking completed here was silently missing from those
      // cards' totals too, same root cause as the bill fix above.
      try {
        const { recordBookingEarning } = require('../../services/earningTrackerService');
        recordBookingEarning({
          date: booking.completedAt,
          totalRevenue: bill.grandTotal || 0,
          platformCommission: bill.companyRevenue || 0,
          vendorEarnings: bill.vendorTotalEarning || 0,
          totalGST: bill.totalGST || 0
        }).catch(err => console.error('[completeSelfJob] Daily tracker failed:', err));
      } catch (trackerErr) {
        console.error('[completeSelfJob] Failed to record daily earning:', trackerErr);
      }
    }

    // ── Notify user ──

    // 1. Notify user that work is completed
    createNotification({
      userId: booking.userId,
      type: 'work_completed',
      title: 'Work Completed',
      message: `Work finished! Your bill is being prepared.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'work_completed',
        bookingId: booking._id.toString(),
        link: `/user/booking/${booking._id}`
      }
    });

    // 2. Notify user with Final Bill and OTP (The missing piece)
    createNotification({
      userId: booking.userId,
      type: 'work_done',
      title: 'Billing Ready',
      // customerPayable, not the gross grandTotal — this is what the customer must actually
      // hand over/verify (cash collection, OTP confirmation), already net of any wallet/promo/
      // voucher/loyalty discount applied at booking time.
      message: (skipCustomerOtp || alreadyPaidOnline)
        ? `Bill Generated: ₹${customerPayable}.`
        : `Bill Generated: ₹${customerPayable}. Your verification OTP is ${payOtp}. Please share this with the professional to complete.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'work_done',
        bookingId: booking._id.toString(),
        ...(skipCustomerOtp || alreadyPaidOnline ? {} : { paymentOtp: payOtp }),
        link: `/user/booking/${booking._id}`
      }
    });

    const io = req.app.get('io');
    if (io) {
      const finalUpdatePayload = {
        bookingId: booking._id,
        status: booking.status,
        finalAmount: customerPayable,
        // Without these here, the customer's OTP popup only appeared once the *next* background
        // poll happened to land — these let the socket merge in SocketContext.jsx show it the
        // instant Work Done actually generates the code.
        ...(booking.customerConfirmationOTP ? { customerConfirmationOTP: booking.customerConfirmationOTP, paymentOtp: booking.paymentOtp } : {})
      };
      io.to(`user_${booking.userId}`).emit('booking_updated', finalUpdatePayload);
      // Also to the completing vendor's own room so ActiveJobs' cache-invalidation listener
      // drops this job out of the list immediately instead of waiting for an unrelated refresh.
      io.to(`vendor_${vendorId}`).emit('booking_updated', finalUpdatePayload);
    }

    // Response: bill totals only, NO vendor earnings exposed
    res.status(200).json({
      success: true,
      message: 'Work done, bill generated',
      data: {
        booking,
        bill: {
          id: bill._id,
          grandTotal,
          totalGST,
          totalServiceBase,
          totalPartsBase
        }
      }
    });
  } catch (error) {
    console.error('Complete self job error:', error);
    res.status(500).json({ success: false, message: 'Failed to complete job' });
  }
};

/**
 * Collect Self Cash
 * ─────────────────
 * Called after user confirms OTP for cash payment.
 *
 * Wallet logic:
 *   dues     += grandTotal          (vendor physically holds this cash)
 *   earnings += vendorTotalEarning  (vendor's rightful share)
 *   Net owed to platform = dues − earnings
 *
 * VendorBill is the ONLY source of truth for earnings.
 */
const collectSelfCash = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { otp } = req.body;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query).select('+paymentOtp');
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.status !== BOOKING_STATUS.WORK_DONE) return res.status(400).json({ success: false, message: 'Work not done yet' });
    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    if (!isAdminNoOtpBooking(booking) && booking.paymentOtp !== otp) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    // ── Fetch the VendorBill (single source of truth) ──
    if (booking.bookingKind === 'revisit') {
      booking.status = BOOKING_STATUS.COMPLETED;
      booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
      booking.paymentMethod = 'revisit';
      booking.completedAt = new Date();
      booking.paymentOtp = undefined;
      booking.customerConfirmationOTP = undefined;
      if (booking.workerId) booking.workDoneApprovalStatus = 'approved';
      await booking.save();

      const { processBookingCompletion } = require('../../services/commissionService');
      await processBookingCompletion(booking._id);
      try {
        const Vendor = require('../../models/Vendor');
        await Vendor.updateWorkStatus(booking.vendorId);
      } catch (error) {
        console.error('[Revisit] Failed to refresh vendor work status:', error);
      }
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        await createNotification({
          userId: booking.userId,
          type: 'work_completed',
          title: 'Revisit Completed',
          message: `Revisit #${booking.bookingNumber} has been completed successfully.`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: { type: 'work_completed', bookingId: String(booking._id), link: `/user/booking/${booking._id}` }
        });
      } catch (error) {
        console.error('[Revisit] Completion notification failed:', error);
      }
      return res.status(200).json({ success: true, message: 'Revisit completion verified.', data: booking });
    }

    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });
    if (!bill) return res.status(500).json({ success: false, message: 'Bill not found — cannot process payment' });

    const grandTotal = Number(bill.grandTotal) || 0;
    const actualVendorId = isWorkerRole ? booking.vendorId : vendorId;

    // The bill's vendorTotalEarning/companyRevenue were already computed correctly back in
    // completeSelfJob — the full cascade through vendorPayoutBase, SGST/CGST, level commission,
    // instant share, and any min-cart service charge. This used to recompute a completely
    // different, cruder "totalBase * 20%" split here and overwrite the bill with it (then run
    // THAT through invoiceService's own GST extraction on top), discarding the real numbers and
    // producing values that didn't even reconcile back to grandTotal (companyRevenue went
    // negative in practice). Trust the bill as the single source of truth instead.
    const vendorEarning = parseFloat((Number(bill.vendorTotalEarning) || 0).toFixed(2));
    const platformFeeAmount = parseFloat((grandTotal - vendorEarning).toFixed(2));
    let transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

    // Invoices are still generated for paperwork, using the bill's real figures — never fed back
    // into the bill itself.
    try {
      if (!booking.invoiceGenerated && actualVendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');
        await generateVendorInvoice(booking._id, actualVendorId, booking.userId, vendorEarning, transactionGroupId);
        await generatePlatformInvoice(booking._id, actualVendorId, booking.userId, platformFeeAmount, transactionGroupId);
        booking.invoiceGenerated = true;
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during cash collection but booking completed:', invoiceErr);
    }

    // ── Update Booking status ──
    booking.status = BOOKING_STATUS.COMPLETED;
    booking.paymentMethod = 'cash collected'; // Standardized label
    booking.paymentStatus = PAYMENT_STATUS.COLLECTED_BY_VENDOR;
    booking.cashCollected = true;
    booking.cashCollectedBy = isWorkerRole ? 'worker' : 'vendor';
    booking.cashCollectorId = vendorId;
    booking.cashCollectedAt = new Date();
    booking.completedAt = new Date();
    booking.paymentOtp = undefined;
    await booking.save();

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    // ── Mark VendorBill paid — vendorTotalEarning/companyRevenue are already correct from
    // completeSelfJob and are deliberately left untouched here ──
    bill.status = 'paid';
    bill.paidAt = new Date();
    await bill.save();

    // Wallet updates and transaction records are centrally processed in processBookingCompletion()
    console.log('[collectSelfCash] Skipping duplicate inline wallet credits/dues increase - processBookingCompletion will execute it.');

    // ── Notify user ──
    const { createNotification } = require('../notificationControllers/notificationController');
    createNotification({
      userId: booking.userId,
      type: 'payment_received',
      title: 'Payment Received (Cash)',
      message: `Payment of ₹${grandTotal} received in cash for booking ${booking.bookingNumber}. Job Completed. Thanks!`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high'
    });

    // ── Update Vendor Performance Stats & Availability ──
    try {
      if (isWorkerRole) {
        const Worker = require('../../models/Worker');
        await Worker.findByIdAndUpdate(vendorId, { status: 'ONLINE' });
      } else {
        const { updateVendorStats } = require('../../utils/vendorStatsHelper');
        const Vendor = require('../../models/Vendor');
        updateVendorStats(vendorId);
        await Vendor.updateWorkStatus(vendorId);
      }
    } catch (statsErr) {
      console.error('Error updating vendor stats after cash collection:', statsErr);
    }

    res.status(200).json({ success: true, message: 'Cash collected, job completed', data: booking });
  } catch (error) {
    console.error('Collect self cash error:', error);
    res.status(500).json({ success: false, message: 'Failed to process cash payment' });
  }
};

const collectAddonCash = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    let query = { _id: id };
    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
    if (isWorkerRole) {
      query.workerId = vendorId;
    } else {
      query.vendorId = vendorId;
    }

    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    if (booking.finalAmount <= booking.totalAmount) {
      return res.status(400).json({ success: false, message: 'No pending addon payment found' });
    }

    const addonAmount = parseFloat((booking.finalAmount - booking.totalAmount).toFixed(2));

    // Sync totalAmount
    booking.totalAmount = booking.finalAmount;
    booking.cashCollected = true;
    booking.cashCollectedAt = new Date();
    booking.cashCollectedBy = isWorkerRole ? 'worker' : 'vendor';
    booking.cashCollectorId = vendorId;

    const Vendor = require('../../models/Vendor');
    const VendorBill = require('../../models/VendorBill');
    const Transaction = require('../../models/Transaction');
    const { rupeesToCredits } = require('../../utils/walletCreditHelper');
    const actualVendorId = isWorkerRole ? booking.vendorId : vendorId;

    // Calculate vendor earnings and admin due for this addon from VendorBill
    let addonVendorShare = 0;
    const bill = await VendorBill.findOne({ bookingId: booking._id });
    if (bill) {
      const addonServicesEarning = (bill.services || [])
        .filter(s => !s.isOriginal)
        .reduce((sum, s) => sum + (Number(s.vendorEarning) || 0), 0);
      const partsEarning = Number(bill.vendorPartsEarning) || 0;
      addonVendorShare = parseFloat((addonServicesEarning + partsEarning).toFixed(2));
    }
    if (addonVendorShare <= 0 || addonVendorShare > addonAmount) {
      const Settings = require('../../models/Settings');
      const settings = await Settings.findOne({ type: 'global' });
      const commPct = settings?.commissionPercentage ?? 20;
      addonVendorShare = parseFloat((addonAmount * (1 - commPct / 100)).toFixed(2));
    }
    const addonAdminDue = parseFloat(Math.max(0, addonAmount - addonVendorShare).toFixed(2));

    // Update vendor wallet atomically: credit profit to credits/earnings, add remaining to dues
    if (actualVendorId) {
      const inc = {
        'wallet.totalCashCollected': addonAmount
      };
      if (addonAdminDue > 0) {
        inc['wallet.dues'] = addonAdminDue;
      }
      // Cash add-on: the vendor already holds their profit in hand — no wallet credit (would be
      // withdrawable twice). Shown in the earnings history only.

      await Vendor.findByIdAndUpdate(actualVendorId, { $inc: inc });
      await Vendor.updateWorkStatus(actualVendorId);
    }

    // Record Transaction for COD Admin Due
    if (addonAdminDue > 0) {
      await Transaction.create({
        vendorId: actualVendorId,
        userId: booking.userId,
        bookingId: booking._id,
        amount: addonAdminDue,
        type: 'cash_collection',
        paymentMethod: 'cash collected',
        description: `COD Admin Due of ₹${addonAdminDue} for addon on booking ${booking.bookingNumber} (Cash collected: ₹${addonAmount}, Vendor profit: ₹${addonVendorShare})`,
        status: 'completed',
        metadata: {
          type: 'addon_cash_admin_due',
          addonAmount,
          addonAdminDue,
          addonVendorShare
        }
      });
    }

    // Record Transaction for Vendor Addon Earnings
    if (addonVendorShare > 0) {
      await Transaction.create({
        vendorId: actualVendorId,
        userId: booking.userId,
        bookingId: booking._id,
        amount: addonVendorShare,
        type: 'earnings_credit',
        paymentMethod: 'system',
        description: `Addon earnings of ₹${addonVendorShare} credited for booking ${booking.bookingNumber}`,
        status: 'completed',
        metadata: {
          type: 'addon_earnings_credit',
          addonAmount,
          addonVendorShare
        }
      });
    }

    booking.addonVendorShareCredited = parseFloat(((booking.addonVendorShareCredited || 0) + addonVendorShare).toFixed(2));
    booking.addonCashCollected = parseFloat(((booking.addonCashCollected || 0) + addonAmount).toFixed(2));
    await booking.save();

    // Without this, the customer's app has no way to find out the addon was settled except the
    // next background poll — usually within a few seconds, but if they only look at the booking
    // again well after this happened, whatever's in the response cache from before this save is
    // what they see, and "Pay Add-on" / "addon pending" keeps showing even though it's resolved
    // (BUG-045). Every other completion/payment path in this file notifies the customer this way.
    const io = req.app.get('io');
    if (io && booking.userId) {
      io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        totalAmount: booking.totalAmount,
        finalAmount: booking.finalAmount,
        cashCollected: booking.cashCollected,
        message: `Addon payment of ₹${addonAmount} collected in cash.`
      });
    }

    return res.status(200).json({ success: true, message: 'Addon cash collection recorded successfully', data: booking });
  } catch (error) {
    console.error('Collect addon cash error:', error);
    return res.status(500).json({ success: false, message: 'Failed to record addon cash collection' });
  }
};

/**
 * Pay Worker (Manual Settlement)
 */
const payWorker = async (req, res) => {
  // Worker payout is retired: the job's money settles to the vendor automatically and workers
  // have no wallet to credit.
  return res.status(410).json({ success: false, message: 'Worker payout is automatic now. Nothing to pay.' });
  // eslint-disable-next-line no-unreachable
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.workerId) {
      return res.status(400).json({ success: false, message: 'No worker assigned to this booking' });
    }

    if (booking.isWorkerPaid) {
      return res.status(400).json({ success: false, message: 'Worker already paid' });
    }

    // Update booking payment status and worker wallet balance
    booking.isWorkerPaid = true;
    booking.workerPaymentStatus = 'SUCCESS';
    booking.workerPaidAt = new Date();

    const workerObj = await require('../../models/Worker').findById(booking.workerId);
    if (workerObj) {
      if (!workerObj.wallet) workerObj.wallet = { balance: 0 };
      const payoutAmount = parseFloat(booking.workerShare || booking.finalAmount || 0);
      workerObj.wallet.balance += payoutAmount;
      await workerObj.save();

      // Record Transaction
      const Transaction = require('../../models/Transaction');
      await Transaction.create({
        vendorId,
        workerId: workerObj._id,
        bookingId: booking._id,
        type: 'worker_payment',
        amount: payoutAmount,
        status: 'completed',
        paymentMethod: 'cash',
        description: `Payment for booking #${booking.bookingNumber}.`,
      });
    }

    await booking.save();

    // Notify Worker
    const { createNotification } = require('../notificationControllers/notificationController');
    createNotification({
      workerId: booking.workerId,
      type: 'payment_received',
      title: 'Payment Received',
      message: `Vendor has paid you for booking ${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    // Send High Priority Push Notification to Worker
    const worker = await require('../../models/Worker').findById(booking.workerId);
    if (worker) {
      const fcmTokens = [
        ...(worker.fcmTokens || []),
        ...(worker.fcmTokenMobile || [])
      ];

      if (fcmTokens.length > 0) {
        const { sendPushNotification } = require('../../services/firebaseAdmin');
        await sendPushNotification(fcmTokens, {
          title: 'Payment Received! 💰',
          body: `Vendor has released your payment for booking #${booking.bookingNumber}. check wallet for details.`,
          data: {
            type: 'payment_received',
            bookingId: booking._id.toString(),
            url: '/worker/wallet'
          },
          highPriority: true
        });
      }
    }

    // Notify Vendor
    createNotification({
      vendorId: vendorId,
      type: 'payment_success',
      title: 'Worker Paid',
      message: `You have successfully marked worker payment for booking ${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    res.status(200).json({
      success: true,
      message: 'Worker payment marked successfully',
      data: booking
    });

  } catch (error) {
    console.error('Pay worker error:', error);
    res.status(500).json({ success: false, message: 'Failed to process worker payment' });
  }
};

/**
 * Get vendor ratings and reviews
 */
const getVendorRatings = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { page = 1, limit = 10 } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const vId = new mongoose.Types.ObjectId(vendorId);

    // Run queries in parallel
    const [bookings, total, stats] = await Promise.all([
      Booking.find({ vendorId, rating: { $ne: null } })
        .populate('userId', 'name profilePhoto')
        .populate('serviceId', 'title iconUrl')
        .populate('workerId', 'name profilePhoto')
        .sort({ reviewedAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Booking.countDocuments({ vendorId, rating: { $ne: null } }),
      Booking.aggregate([
        { $match: { vendorId: vId, rating: { $ne: null } } },
        {
          $group: {
            _id: null,
            averageRating: { $avg: '$rating' },
            totalReviews: { $sum: 1 },
            star5: { $sum: { $cond: [{ $eq: ['$rating', 5] }, 1, 0] } },
            star4: { $sum: { $cond: [{ $eq: ['$rating', 4] }, 1, 0] } },
            star3: { $sum: { $cond: [{ $eq: ['$rating', 3] }, 1, 0] } },
            star2: { $sum: { $cond: [{ $eq: ['$rating', 2] }, 1, 0] } },
            star1: { $sum: { $cond: [{ $eq: ['$rating', 1] }, 1, 0] } },
          }
        }
      ])
    ]);

    res.status(200).json({
      success: true,
      data: bookings,
      stats: stats[0] || { averageRating: 0, totalReviews: 0, star5: 0, star4: 0, star3: 0, star2: 0, star1: 0 },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor ratings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch ratings'
    });
  }
};

/**
 * Get pending booking requests for vendor (for reconnection)
 * Called when vendor app reconnects to fetch any missed alerts
 */
const getPendingBookings = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const BookingRequest = require('../../models/BookingRequest');

    // Get all pending booking requests for this vendor
    const pendingRequests = await BookingRequest.find({
      vendorId,
      status: { $in: ['PENDING', 'VIEWED'] }
    })
      .populate({
        path: 'bookingId',
        // Matches either an unclaimed broadcast (vendorId: null, still SEARCHING) or a booking
        // admin manually assigned to THIS vendor (vendorId set, status REQUESTED) — without the
        // second branch, an admin-assigned BookingRequest was always populated to null here (its
        // booking has vendorId set) and silently dropped by the "bookingId !== null" filter below,
        // so this reconnect-replay endpoint never surfaced admin assignments at all.
        match: {
          $or: [
            { status: BOOKING_STATUS.SEARCHING, vendorId: null },
            { status: BOOKING_STATUS.REQUESTED, vendorId }
          ]
        },
        populate: [
          { path: 'userId', select: 'name' },
          {
            path: 'serviceId',
            select: 'title iconUrl categoryId',
            populate: { path: 'categoryId', select: 'title' }
          }
        ]
      })
      .sort({ sentAt: -1 })
      .limit(20);

    // Filter out null bookings (already accepted by others)
    const validRequests = pendingRequests.filter(r => r.bookingId !== null);

    // Format response
    const Category = require('../../models/Category');
    const PricingConfig = require('../../models/PricingConfig');

    const bookings = await Promise.all(validRequests.map(async (r) => {
      // Calculate required credits
      let requiredCredits = 0;
      try {
        const pricings = await PricingConfig.find({ serviceId: r.bookingId.serviceId?._id || r.bookingId.serviceId });
        // Zone/variant-aware selection (pricingResolver.js) — must match what acceptBooking
        // actually charges, same reasoning as the acceptanceFee summing right below.
        const { resolvePricingRow } = require('../../utils/pricingResolver');
        const pricing = resolvePricingRow(pricings, r.bookingId);
        // Summed across every booked item — must match what acceptBooking actually charges.
        let acceptanceFee = 0;
        try {
          const Service = require('../../models/Service');
          const serviceDoc = await Service.findById(r.bookingId.serviceId).select('serviceType packages serviceGroups variants').lean();
          acceptanceFee = calculateTotalAcceptanceFee(serviceDoc, r.bookingId.bookedItems);

          // A booking can also bundle several free-form "variant" add-ons picked together
          // instead of fixed packages — each has its own vendorAcceptanceFee on a per-variant
          // PricingConfig row, so it must be summed too rather than falling through to a
          // single arbitrary record below.
          if (acceptanceFee === 0) {
            acceptanceFee = calculateVariantAcceptanceFee(serviceDoc, r.bookingId.dynamicFields, pricings, {
              zoneId: r.bookingId.zoneId,
              cityId: r.bookingId.cityId,
              brandId: r.bookingId.brandId
            });
          }

          // Several SEPARATE bookedItems, each its own variant-based service line — sum each
          // distinct variant's own fee once, rather than falling through to a single arbitrary
          // PricingConfig record below.
          if (acceptanceFee === 0) {
            acceptanceFee = calculateAcceptanceFeeForBookedVariants(r.bookingId, pricings, { zoneId: r.bookingId.zoneId });
          }
        } catch (err) {
          console.error('[getPendingBookings] Error checking sub-package acceptance fee:', err);
        }

        if (acceptanceFee === 0) {
          acceptanceFee = (pricing && pricing.vendorAcceptanceFee) ? Number(pricing.vendorAcceptanceFee) : 0;
        }
        // In Credits, at the admin-configurable ₹-per-Credit rate — matches exactly what
        // acceptBooking deducts from the vendor's wallet.
        if (acceptanceFee > 0) {
          const { rupeesToCredits } = require('../../utils/walletCreditHelper');
          requiredCredits = await rupeesToCredits(acceptanceFee);
        }
      } catch (priceErr) {
        console.error('[getPendingBookings] Error calculating required credits:', priceErr);
      }

      return {
        requestId: r._id,
        bookingId: r.bookingId._id,
        bookingNumber: r.bookingId.bookingNumber,
        serviceName: r.bookingId.serviceId?.title || r.bookingId.serviceName,
        // Was previously dropped entirely — the frontend card falls back to a generic bell icon
        // whenever categoryIcon is empty because it has no per-service image to fall back to.
        serviceId: r.bookingId.serviceId ? {
          _id: r.bookingId.serviceId._id,
          title: r.bookingId.serviceId.title,
          iconUrl: r.bookingId.serviceId.iconUrl
        } : null,
        customerName: r.bookingId.userId?.name,
        scheduledDate: r.bookingId.scheduledDate,
        scheduledTime: r.bookingId.scheduledTime,
        // Pending offers must not disclose the customer's precise location before acceptance.
        address: 'Accept the booking to view the location',
        price: r.bookingId.finalAmount,
        distance: r.distance,
        wave: r.wave,
        sentAt: r.sentAt,
        status: r.status,
        serviceCategory: r.bookingId.serviceCategory,
        brandName: r.bookingId.brandName,
        brandIcon: r.bookingId.brandIcon,
        categoryIcon: r.bookingId.categoryIcon,
        createdAt: r.bookingId.createdAt,
        expiresAt: r.bookingId.expiresAt,
        requiredCredits: requiredCredits,
        deductionAmount: requiredCredits // fallback
      };
    }));

    res.status(200).json({
      success: true,
      data: bookings,
      count: bookings.length
    });
  } catch (error) {
    console.error('Get pending bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch pending bookings'
    });
  }
};

const reconfirmBooking = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { action } = req.body; // 'CONFIRM' or 'DECLINE'

    if (!['CONFIRM', 'DECLINE'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Invalid action. Must be CONFIRM or DECLINE.' });
    }

    const booking = await Booking.findById(id).populate('vendorId', 'name businessName');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.vendorId || booking.vendorId._id.toString() !== vendorId.toString()) {
      return res.status(403).json({ success: false, message: 'You are not authorized to reconfirm this booking' });
    }

    const Vendor = require('../../models/Vendor');

    if (action === 'CONFIRM') {
      booking.reconfirmationStatus = 'CONFIRMED';
      booking.reconfirmedAt = new Date();
      booking.bookingRiskStatus = 'NORMAL';
      await booking.save();

      // Update vendor reserved status
      await Vendor.findByIdAndUpdate(vendorId, {
        availabilityStatus: 'RESERVED',
        availability: 'ON_JOB',
        workStatus: 'busy'
      });

      res.status(200).json({
        success: true,
        message: 'Booking reconfirmed successfully',
        data: booking
      });
    } else {
      // DECLINE Action
      booking.reconfirmationStatus = 'DECLINED';
      booking.bookingRiskStatus = 'HIGH';
      await booking.save();

      // Clear vendor reservation fields since they declined
      await Vendor.findByIdAndUpdate(vendorId, {
        availabilityStatus: 'ONLINE',
        availability: 'AVAILABLE',
        workStatus: 'available',
        reservedFrom: null,
        reservedBookingId: null
      });

      // Escalation Alert
      const vendorName = booking.vendorId?.businessName || booking.vendorId?.name || 'Vendor';
      const city = booking.address?.city || '';
      const message = `Vendor ${vendorName} DECLINED scheduled booking #${booking.bookingNumber}. Slot: ${booking.scheduledTime || `${booking.timeSlot?.start} - ${booking.timeSlot?.end}`}. Manual intervention required.`;

      // Find City Admins
      const Admin = require('../../models/Admin');
      const City = require('../../models/City');

      const cityDoc = await City.findOne({ name: new RegExp(`^${city}$`, 'i') });
      let adminQuery = { role: 'admin' };
      if (cityDoc) {
        adminQuery = {
          $or: [
            { role: 'admin' },
            { role: 'CITY_ADMIN', assignedCities: cityDoc._id }
          ]
        };
      }

      const admins = await Admin.find(adminQuery);
      const { createNotification } = require('../notificationControllers/notificationController');

      const io = req.app.get('io');
      for (const admin of admins) {
        createNotification({
          adminId: admin._id,
          type: 'booking_escalation',
          title: 'Booking Declined (High Risk)',
          message,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_escalation',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        });

        if (io) {
          io.to(`admin_${admin._id.toString()}`).emit('booking_escalation', {
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            message,
            severity: 'HIGH'
          });
        }
      }

      res.status(200).json({
        success: true,
        message: 'Booking declined. Escalation sent to support.',
        data: booking
      });
    }
  } catch (error) {
    console.error('Reconfirm booking error:', error);
    res.status(500).json({ success: false, message: 'Server error during reconfirmation' });
  }
};

const requestCancelBooking = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
    }

    const booking = await Booking.findOne({ _id: id, vendorId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (['cancelled', 'completed'].includes(booking.status)) {
      return res.status(400).json({ 
        success: false, 
        message: `Cannot request cancellation for a booking that is already ${booking.status}` 
      });
    }

    booking.cancelRequestStatus = 'pending';
    booking.cancelRequestedBy = 'vendor';
    booking.cancelRequestReason = reason;
    booking.cancelRequestAt = new Date();
    await booking.save();

    console.log(`[CancelRequest] Vendor ${vendorId} requested cancellation for booking ${booking.bookingNumber}`);

    // Send notifications to admins — ONE socket event only
    try {
      const Admin = require('../../models/Admin');
      const { createNotification } = require('../notificationControllers/notificationController');

      const admins = await Admin.find({ role: { $in: ['admin', 'super_admin', 'super-admin'] } });
      const { getIO } = require('../../sockets');
      const io = getIO();
      const msg = `Vendor has requested cancellation for Booking #${booking.bookingNumber}. Reason: ${reason}`;

      // Create one DB notification per admin
      for (const admin of admins) {
        createNotification({
          adminId: admin._id,
          type: 'booking_escalation',
          title: 'Cancellation Request (Vendor)',
          message: msg,
          relatedId: booking._id,
          relatedType: 'booking',
          skipPush: true,
          pushData: {
            type: 'booking_escalation',
            bookingId: booking._id.toString(),
            link: `/admin/bookings/${booking._id}`
          }
        });
      }

      // Emit socket event ONCE to 'all_admins' room
      if (io) {
        io.to('all_admins').emit('booking_escalation', {
          bookingId: booking._id,
          bookingNumber: booking.bookingNumber,
          message: msg,
          severity: 'MEDIUM',
          playSound: true
        });
      }
    } catch (notifErr) {
      console.error('Error notifying admins about vendor cancellation request:', notifErr);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request submitted to admin successfully',
      data: booking
    });
  } catch (error) {
    console.error('Vendor request cancel booking error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to submit cancellation request' });
  }
};

const acceptReschedule = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const Booking = require('../../models/Booking');
    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.rescheduleRequest || booking.rescheduleRequest.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending reschedule request found' });
    }

    // Apply reschedule
    booking.scheduledDate = booking.rescheduleRequest.newScheduledDate;
    booking.scheduledTime = booking.rescheduleRequest.newScheduledTime;
    booking.timeSlot = booking.rescheduleRequest.newTimeSlot;
    booking.hasBeenRescheduled = true;

    // Clear request
    booking.rescheduleRequest.status = 'accepted';
    
    await booking.save();

    // Update vendor work status to adjust busy slots
    const Vendor = require('../../models/Vendor');
    await Vendor.updateWorkStatus(vendorId);

    // Notify user
    const { createNotification } = require('../notificationControllers/notificationController');
    await createNotification({
      userId: booking.userId,
      type: 'reschedule_accepted',
      title: 'Reschedule Accepted',
      message: `Vendor has accepted your rescheduled time for booking ${booking.bookingNumber}.`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    res.status(200).json({
      success: true,
      message: 'Reschedule request accepted successfully',
      data: booking
    });
  } catch (error) {
    console.error('Accept reschedule error:', error);
    res.status(500).json({ success: false, message: 'Failed to accept reschedule request' });
  }
};

/**
 * Shared core of "vendor didn't accept a reschedule": unassign the vendor, apply the
 * newly-requested time, and kick off a fresh broadcast to all eligible vendors
 * (including the previously-assigned one — there is no exclusion list, by design).
 * Used both by the vendor's explicit Reject action and by the scheduler's auto-timeout
 * task when a vendor never responds within Settings.rescheduleResponseTimeoutMinutes.
 * `booking` must be a full mongoose document (not .lean()) with a pending rescheduleRequest.
 */
const unassignVendorForPendingReschedule = async (booking) => {
  const previousVendorId = booking.vendorId;

  // Vendor didn't accept (rejected or timed out): unassign and change status to searching
  booking.rescheduleRequest.status = 'rejected';

  // Unassign vendor
  booking.vendorId = null;
  booking.status = 'searching';
  booking.workerId = null;

  // Apply reschedule since user wanted it
  booking.scheduledDate = booking.rescheduleRequest.newScheduledDate;
  booking.scheduledTime = booking.rescheduleRequest.newScheduledTime;
  booking.timeSlot = booking.rescheduleRequest.newTimeSlot;
  booking.hasBeenRescheduled = true;

  await booking.save();

  // Free the previous vendor and sync their busy status
  if (previousVendorId) {
    const Vendor = require('../../models/Vendor');
    await Vendor.findByIdAndUpdate(previousVendorId, {
      availability: 'AVAILABLE',
      workStatus: 'available',
      availabilityStatus: 'ONLINE',
      reservedFrom: null,
      reservedBookingId: null
    });
    await Vendor.updateWorkStatus(previousVendorId);
  }

  // Trigger broadcast booking search for new vendors in the background
  const { getScheduler } = require('../../services/bookingScheduler');
  const scheduler = getScheduler();
  if (scheduler) {
    scheduler.broadcastBookingSearch(booking._id).catch(err => {
      console.error('[unassignVendorForPendingReschedule] Background broadcast failed:', err);
    });
  }

  const { createNotification } = require('../notificationControllers/notificationController');
  await createNotification({
    userId: booking.userId,
    type: 'reschedule_rejected',
    title: 'Reschedule: Finding New Vendor',
    message: `Your previously assigned vendor couldn't accommodate the new time. We are finding a new vendor for booking ${booking.bookingNumber}.`,
    relatedId: booking._id,
    relatedType: 'booking'
  });

  return booking;
};

const rejectReschedule = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const Booking = require('../../models/Booking');
    const booking = await Booking.findOne({ _id: id, vendorId });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.rescheduleRequest || booking.rescheduleRequest.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending reschedule request found' });
    }

    await unassignVendorForPendingReschedule(booking);

    res.status(200).json({
      success: true,
      message: 'Reschedule request rejected. Vendor freed and broadcast initiated.',
      data: booking
    });
  } catch (error) {
    console.error('Reject reschedule error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject reschedule request' });
  }
};
const refundVendorLeadFee = async (bookingId, specificVendorId = null) => {
  try {
    const CreditTransaction = require('../../models/CreditTransaction');
    const Vendor = require('../../models/Vendor');
    const Booking = require('../../models/Booking');

    // 1. Find the booking
    const booking = await Booking.findById(bookingId);
    if (!booking) return;

    if (booking.leadFeeRefunded) {
      console.log(`[RefundLeadFee] Booking #${booking.bookingNumber} lead fee already marked as refunded`);
      return;
    }

    const vendorId = specificVendorId || booking.vendorId;
    if (!vendorId) return;

    // New model: the fee is a frozen hold — cancelling just releases it back to the vendor.
    const { releaseLeadFeeHold } = require('../../services/leadFeeHoldService');
    const released = await releaseLeadFeeHold(booking._id, 'cancelled', vendorId);
    if (released) return;

    // 2. Find if there is a 'lead_deduct' transaction for this booking and vendor
    const txn = await CreditTransaction.findOne({
      vendorId: vendorId,
      type: 'lead_deduct',
      $or: [
        { referenceId: booking._id },
        { bookingId: booking._id }
      ]
    });

    if (!txn) {
      console.log(`[RefundLeadFee] No lead_deduct transaction found for booking #${booking.bookingNumber} and vendor ${vendorId}`);
      return;
    }

    // 3. Check if we already refunded this booking for this vendor
    const existingRefund = await CreditTransaction.findOne({
      vendorId: vendorId,
      type: 'refund',
      $or: [
        { referenceId: booking._id },
        { bookingId: booking._id }
      ]
    });

    if (existingRefund) {
      console.log(`[RefundLeadFee] Refund already processed for booking #${booking.bookingNumber} and vendor ${vendorId}`);
      await Booking.findByIdAndUpdate(booking._id, { leadFeeRefunded: true });
      return;
    }

    // 4. Refund the credits to vendor
    const refundCredits = txn.amount;
    if (refundCredits > 0) {
      const { creditsToRupees } = require('../../utils/walletCreditHelper');
      const refundRupees = await creditsToRupees(refundCredits);

      await Vendor.findByIdAndUpdate(vendorId, {
        $inc: {
          'wallet.credits': refundCredits,
          'wallet.incentives': refundRupees
        }
      });

      await CreditTransaction.create({
        vendorId: vendorId,
        referenceId: booking._id,
        bookingId: booking._id,
        type: 'refund',
        amount: refundCredits,
        description: `Refund for cancelled booking #${booking.bookingNumber}`,
        status: 'completed'
      });

      await Booking.findByIdAndUpdate(booking._id, { leadFeeRefunded: true });

      // Mirror the reversal on admin's own revenue ledger — the acceptance fee was recorded as
      // admin income the moment the vendor accepted (see acceptBooking's 'booking_acceptance'
      // Transaction); refunding the vendor without also reversing that would leave admin's
      // history overstating revenue that was actually given back.
      const Transaction = require('../../models/Transaction');
      await Transaction.create({
        vendorId: vendorId,
        bookingId: booking._id,
        zoneId: booking.zoneId || null,
        amount: await creditsToRupees(refundCredits), // Credits back to ₹ at the current admin-configured rate
        type: 'refund',
        status: 'completed',
        paymentMethod: 'wallet',
        description: `Lead acceptance fee refunded to vendor for cancelled booking #${booking.bookingNumber}`
      });

      console.log(`[RefundLeadFee] Successfully refunded ${refundCredits} credits to vendor ${vendorId} for booking #${booking.bookingNumber}`);
    }
  } catch (err) {
    console.error('[RefundLeadFee] Error during lead fee refund:', err);
  }
};

/**
 * Approve Worker's Work Done
 */
/**
 * Approves a worker's submitted work: customer gets the bill / OTP, status moves on, worker is told.
 * Runs automatically the moment the worker submits (no vendor approve/reject step).
 * Caller guarantees booking.status === WORK_DONE_SUBMITTED. `io` is the socket server (may be null).
 */
const applyWorkApproval = async (booking, io) => {
  const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
  const skipCustomerOtp = isAdminNoOtpBooking(booking);
  // Same reasoning as completeSelfJob: a completion OTP only exists to confirm CASH changed
  // hands, and paymentMethod alone isn't proof of payment (see the comment there).
  const alreadyPaidOnline = ['success', 'completed'].includes(booking.paymentStatus);

  let payOtp;
  if (skipCustomerOtp || alreadyPaidOnline) {
    booking.paymentOtp = undefined;
    booking.customerConfirmationOTP = undefined;
  } else {
    payOtp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
    booking.paymentOtp = payOtp;
    // See completeSelfJob — the customer's live OTP popup only ever keys off
    // customerConfirmationOTP, never paymentOtp.
    booking.customerConfirmationOTP = payOtp;
  }

  // Same reasoning as completeSelfJob — an already-paid booking has nothing left to collect or
  // verify, so it finishes right here instead of sitting at WORK_DONE with no vendor-side
  // action able to move it forward.
  if (skipCustomerOtp || alreadyPaidOnline) {
    booking.status = BOOKING_STATUS.COMPLETED;
    booking.completedAt = new Date();
    // Same gap as completeSelfJob's identical branch — this online-paid/no-OTP path never
    // otherwise touches the bill, leaving it at 'generated' forever and invisible to Admin
    // Revenue's entity==='admin' view (which only reads status:'paid' bills). Nothing left to
    // collect or verify here, so mark it settled now.
    try {
      const VendorBill = require('../../models/VendorBill');
      const bill = await VendorBill.findOne({ bookingId: booking._id });
      if (bill && bill.status !== 'paid') {
        bill.status = 'paid';
        bill.paidAt = new Date();
        await bill.save();
      }
      // Same gap as completeSelfJob's identical branch, one level up: the daily
      // PlatformEarning tally behind Admin Revenue's stats cards (Total Revenue/Commission/Net
      // Income) is only ever updated by recordBookingEarning, which this path never calls.
      if (bill) {
        const { recordBookingEarning } = require('../../services/earningTrackerService');
        recordBookingEarning({
          date: booking.completedAt,
          totalRevenue: bill.grandTotal || 0,
          platformCommission: bill.companyRevenue || 0,
          vendorEarnings: bill.vendorTotalEarning || 0,
          totalGST: bill.totalGST || 0
        }).catch(err => console.error('[approveWorkerWork] Daily tracker failed:', err));
      }
    } catch (billErr) {
      console.error('[approveWorkerWork] Failed to mark bill paid for online-paid completion:', billErr);
    }
  } else {
    booking.status = BOOKING_STATUS.WORK_DONE;
  }
  booking.workDoneApprovalStatus = 'approved';
  booking.workDoneRejectionReason = null;
  // No separate "pay worker" step any more: the job's money is settled to the vendor by the normal
  // completion flow, so the worker-payout flag is closed here (no worker wallet credit).
  booking.isWorkerPaid = true;
  booking.workerPaymentStatus = 'PAID';
  booking.workerPaidAt = new Date();
  await booking.save();

  if (skipCustomerOtp || alreadyPaidOnline) {
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));
  }

  // ── Notify user and worker ──
  const { createNotification } = require('../notificationControllers/notificationController');

  // 1. Notify customer that work is approved/completed & ready for payment
  createNotification({
    userId: booking.userId,
    type: 'work_completed',
    title: 'Work Completed',
    message: `Work finished! Your bill is being prepared.`,
    relatedId: booking._id,
    relatedType: 'booking',
    priority: 'high',
    pushData: {
      type: 'work_completed',
      bookingId: booking._id.toString(),
      link: `/user/booking/${booking._id}`
    }
  });

  createNotification({
    userId: booking.userId,
    type: 'work_done',
    title: 'Billing Ready',
    message: (skipCustomerOtp || alreadyPaidOnline)
      ? `Bill Generated: ₹${booking.finalAmount}.`
      : `Bill Generated: ₹${booking.finalAmount}. Your verification OTP is ${payOtp}. Please share this with the professional to complete.`,
    relatedId: booking._id,
    relatedType: 'booking',
    priority: 'high',
    pushData: {
      type: 'work_done',
      bookingId: booking._id.toString(),
      ...(skipCustomerOtp || alreadyPaidOnline ? {} : { paymentOtp: payOtp }),
      link: `/user/booking/${booking._id}`
    }
  });

  // 2. Notify worker that work is approved
  if (booking.workerId) {
    createNotification({
      userId: booking.workerId,
      type: 'work_approved',
      title: 'Work Approved! 🎉',
      message: `Vendor approved your work for booking ${booking.bookingNumber}. You can now collect payment/OTP.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'work_approved',
        bookingId: booking._id.toString(),
        link: `/worker/booking/${booking._id}`
      }
    });

    // Emit socket event to worker
    const io = io;
    if (io) {
      io.to(`worker_${booking.workerId}`).emit('work_approved', {
        bookingId: booking._id,
        status: booking.status,
        message: 'Your work has been approved by the vendor',
        sound: 'play'
      });
    }
  }

  if (io) {
    io.to(`user_${booking.userId}`).emit('booking_updated', {
      bookingId: booking._id,
      status: booking.status,
      finalAmount: booking.finalAmount,
      ...(booking.customerConfirmationOTP ? { customerConfirmationOTP: booking.customerConfirmationOTP, paymentOtp: booking.paymentOtp } : {})
    });
  }
  return booking;
};

const approveWorkerWork = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const booking = await Booking.findOne({ _id: id, vendorId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.status !== BOOKING_STATUS.WORK_DONE_SUBMITTED) {
      return res.status(400).json({ success: false, message: 'Booking is not in work_done_submitted state' });
    }

    await applyWorkApproval(booking, req.app.get('io'));

    res.status(200).json({
      success: true,
      message: 'Work approved successfully',
      data: booking
    });
  } catch (error) {
    console.error('Approve worker work error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve work' });
  }
};

/**
 * Reject Worker's Work Done
 */
const rejectWorkerWork = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { reason } = req.body;

    const booking = await Booking.findOne({ _id: id, vendorId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.status !== BOOKING_STATUS.WORK_DONE_SUBMITTED) {
      return res.status(400).json({ success: false, message: 'Booking is not in work_done_submitted state' });
    }

    // Revert status to IN_PROGRESS so worker must resubmit
    booking.status = BOOKING_STATUS.IN_PROGRESS;
    booking.workDoneApprovalStatus = 'rejected';
    booking.workDoneRejectionReason = reason || 'Work done rejected by vendor. Please recheck or upload photos again.';
    
    // Clear work photos since it was rejected, to allow new ones to be uploaded/re-submitted
    booking.workPhotos = []; 
    await booking.save();

    // ── Notify worker ──
    const { createNotification } = require('../notificationControllers/notificationController');

    if (booking.workerId) {
      createNotification({
        userId: booking.workerId,
        type: 'work_rejected',
        title: 'Work Rejected ❌',
        message: `Vendor rejected your work for booking ${booking.bookingNumber}. Reason: ${booking.workDoneRejectionReason}`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high',
        pushData: {
          type: 'work_rejected',
          bookingId: booking._id.toString(),
          reason: booking.workDoneRejectionReason,
          link: `/worker/booking/${booking._id}`
        }
      });

      // Emit socket event to worker
      const io = req.app.get('io');
      if (io) {
        io.to(`worker_${booking.workerId}`).emit('work_rejected', {
          bookingId: booking._id,
          status: booking.status,
          reason: booking.workDoneRejectionReason,
          message: 'Your work has been rejected by the vendor',
          sound: 'play'
        });
      }
    }

    res.status(200).json({
      success: true,
      message: 'Work rejected successfully, worker notified to resubmit',
      data: booking
    });
  } catch (error) {
    console.error('Reject worker work error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject work' });
  }
};

module.exports = {
  getVendorBookings,
  getBookingById,
  acceptBooking,
  rejectBooking,
  assignWorker,
  updateBookingStatus,
  addVendorNotes,
  startSelfJob,
  vendorReachedLocation,
  verifySelfVisit,
  completeSelfJob,
  collectSelfCash,
  collectAddonCash,
  payWorker,
  getVendorRatings,
  getPendingBookings,
  reconfirmBooking,
  cancelAcceptedBooking,
  requestCancelBooking,
  acceptReschedule,
  rejectReschedule,
  unassignVendorForPendingReschedule,
  refundVendorLeadFee,
  approveWorkerWork,
  rejectWorkerWork
};
