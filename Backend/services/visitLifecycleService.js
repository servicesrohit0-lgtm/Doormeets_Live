const Booking = require('../models/Booking');
const BookingVisit = require('../models/BookingVisit');
const Service = require('../models/Service');
const ServiceWorkflow = require('../models/ServiceWorkflow');
const Vendor = require('../models/Vendor');
const Transaction = require('../models/Transaction');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../utils/constants');
const { uploadBookingPhotos } = require('../utils/bookingPhotoUpload');

const VISIT_ACTIVE_STATUSES = ['pending', 'assigned', 'on_the_way', 'in_progress'];

/**
 * Matches a booked cart item's title (e.g. "AC Annual Care - Basic Plus") against a service's
 * package/plan titles. Tries exact title, then "... - Plan Title" suffix, across EVERY package
 * before ever falling back to loose substring containment — a single-pass predicate that OR'd all
 * three together let a shorter plan title that happens to be a substring of a longer one (e.g.
 * "Basic" inside "Basic Plus") win the match whenever it came first in the array, regardless of
 * which plan was actually booked.
 */
const matchPackageByTitle = (packages, bookedTitle) => {
  if (!Array.isArray(packages) || !bookedTitle) return null;
  return packages.find(pkg => pkg.title === bookedTitle)
    || packages.find(pkg => pkg.title && bookedTitle.endsWith(` - ${pkg.title}`))
    || packages.find(pkg => pkg.title && bookedTitle.includes(pkg.title))
    || null;
};

/**
 * Multi-visit bookings carry more than one scheduled visit. Single-visit bookings are unchanged.
 */
const isMultiVisitBooking = (booking) => {
  const total = Number(booking?.totalVisits) || 0;
  if (total > 1) return true;
  if (Array.isArray(booking?.visits) && booking.visits.length > 1) return true;
  return false;
};

const resolveTotalVisits = (booking, visits = []) => {
  const fromBooking = Number(booking?.totalVisits);
  if (fromBooking > 1) return fromBooking;
  if (visits.length > 1) return visits.length;
  return 1;
};

const getVisitsForBooking = async (bookingId) => {
  return BookingVisit.find({ bookingId }).sort({ visitNumber: 1 }).lean();
};

const getCurrentVisit = async (booking) => {
  const visitNumber = Number(booking.currentVisitNumber) || 1;
  const visit = await BookingVisit.findOne({ bookingId: booking._id, visitNumber }).lean();
  if (visit) return visit;

  const visits = await getVisitsForBooking(booking._id);
  return visits.find(v => VISIT_ACTIVE_STATUSES.includes(v.status))
    || visits.find(v => v.status !== 'completed' && v.status !== 'cancelled')
    || visits[0]
    || null;
};

const isLastVisit = (booking, visit) => {
  const total = resolveTotalVisits(booking);
  return !visit || Number(visit.visitNumber) >= total;
};

const buildVisitSummary = (booking, visits = []) => {
  const totalVisits = resolveTotalVisits(booking, visits);
  const completedVisitCount = Number(booking.completedVisitCount)
    || visits.filter(v => v.status === 'completed').length;
  const currentVisitNumber = Number(booking.currentVisitNumber) || 1;
  const currentVisit = visits.find(v => v.visitNumber === currentVisitNumber)
    || visits.find(v => VISIT_ACTIVE_STATUSES.includes(v.status))
    || null;

  return {
    isMultiVisit: totalVisits > 1,
    totalVisits,
    completedVisitCount,
    currentVisitNumber,
    currentVisitId: currentVisit?._id || null,
    // What the customer owes for the CURRENT visit specifically — used by the "Collect Payment"
    // card so it shows this visit's slice of the booking, not the whole package price. Only
    // meaningful before that visit has been paid; once settled the real figure lives on
    // visit.earningsReleasedAmount (vendor's cut) instead.
    currentVisitAmountDue: currentVisit && currentVisit.status !== 'completed'
      ? computeVisitGrossAmount(Number(booking.finalAmount) || 0, totalVisits, currentVisit.visitNumber)
      : 0,
    visits: visits.map(v => ({
      _id: v._id,
      visitNumber: v.visitNumber,
      title: v.title,
      scheduledDate: v.scheduledDate,
      status: v.status,
      journeyStartedAt: v.journeyStartedAt || null,
      visitedAt: v.visitedAt || null,
      workDoneAt: v.workDoneAt || null,
      completedAt: v.completedAt || null,
      earningsReleasedAmount: v.earningsReleasedAmount || 0,
      paymentMethod: v.paymentMethod || null,
      cashCollected: !!v.cashCollected
    })),
    totalVendorShare: Number(booking.vendorShare) || 0,
    releasedAmount: Number(booking.multiVisitReleasedAmount) || 0,
    pendingReleaseAmount: Math.max(0, (Number(booking.vendorShare) || 0) - (Number(booking.multiVisitReleasedAmount) || 0))
  };
};

/**
 * Resolve visit count from subscription package credits when workflow is missing.
 */
const resolveVisitCountFromBooking = async (booking) => {
  const workflow = await ServiceWorkflow.findOne({ serviceId: booking.serviceId }).lean();
  if (workflow && workflow.totalVisits > 1) {
    return {
      totalVisits: workflow.totalVisits,
      workflowType: workflow.workflowType || 'multi_visit',
      frequency: workflow.frequency || 'none'
    };
  }

  const service = await Service.findById(booking.serviceId).select('serviceType packages').lean();
  if (!service) {
    return { totalVisits: 1, workflowType: 'single_visit', frequency: 'none' };
  }

  if (service.serviceType === 'subscription_base' && Array.isArray(service.packages)) {
    const bookedTitle = booking.bookedItems?.[0]?.card?.title || booking.bookedItems?.[0]?.title;
    const matchedPkg = matchPackageByTitle(service.packages, bookedTitle);
    const credits = Number(matchedPkg?.visitsCredits) || 0;
    if (credits > 1) {
      return {
        totalVisits: credits,
        workflowType: 'subscription',
        frequency: matchedPkg?.visitFrequency || 'monthly'
      };
    }
  }

  if (workflow) {
    return {
      totalVisits: Math.max(1, workflow.totalVisits || 1),
      workflowType: workflow.workflowType || 'single_visit',
      frequency: workflow.frequency || 'none'
    };
  }

  return { totalVisits: 1, workflowType: 'single_visit', frequency: 'none' };
};

/**
 * Lightweight vendor-share estimate for per-visit release (uses package payout when available).
 */
const estimateVendorShare = async (booking) => {
  if (booking.vendorShare > 0) return Number(booking.vendorShare);

  const PricingConfig = require('../models/PricingConfig');
  const { resolveTotalVendorPayoutBase } = require('../utils/pricingResolver');
  const pricings = await PricingConfig.find({ serviceId: booking.serviceId, isActive: { $ne: false } }).lean();

  let payout = 0;
  // Lines of several DIFFERENT services: each priced on its own service (utils/bookingPayout.js).
  const { resolveMultiServicePayout } = require('../utils/bookingPayout');
  const multiServicePayout = await resolveMultiServicePayout(booking, { activeOnly: true });
  if (multiServicePayout) payout = multiServicePayout.totalPayoutBase;

  const serviceDoc = await Service.findById(booking.serviceId).select('packages serviceGroups serviceType').lean();
  const firstLine = booking.bookedItems?.[0];
  const bookedTitle = firstLine?.card?.title || firstLine?.title;

  if (!payout && serviceDoc && bookedTitle) {
    const matchedPkg = matchPackageByTitle(serviceDoc.packages, bookedTitle);
    if (matchedPkg?.vendorPayout) {
      payout = Number(matchedPkg.vendorPayout) * (Number(firstLine?.quantity) || 1);
    }
  }

  // Sums every distinct booked variant's own payout (e.g. two different services booked
  // together), not just one resolved row × the booking's whole quantity — see
  // resolveTotalVendorPayoutBase's own doc comment for why a single-row lookup silently drops
  // every service beyond the first one it matches.
  if (!payout && pricings.length) {
    payout = resolveTotalVendorPayoutBase(pricings, booking).totalPayoutBase;
  }

  if (!payout) {
    const amount = Number(booking.originalAmount || booking.finalAmount || booking.basePrice || 0);
    payout = parseFloat((amount * 0.7).toFixed(2));
  }

  // Run the gross payout base through the SAME sgst/cgst → platform commission → level commission
  // cascade every other payout path in this codebase uses (commissionService.applyVendorDeductions),
  // instead of handing it out raw. Previously each intermediate visit released this untaxed gross
  // figure directly, so by the time the final visit's REAL net vendorShare was computed (with the
  // real cascade, via processBookingCompletion), it was often already smaller than what had already
  // been paid out across the earlier visits — clipping the last visit's release to ₹0 (and crediting
  // no earnings transaction for it at all) via the max(0, vendorShare - alreadyReleased) guard in
  // commissionService, while the vendor had been net over-paid on the visits before it.
  try {
    const Settings = require('../models/Settings');
    const { getVendorTaxPercents, applyVendorDeductions } = require('./commissionService');
    const settings = await Settings.findOne({ type: 'global' });
    const vendor = booking.vendorId ? await Vendor.findById(booking.vendorId).select('vendorType currentLevel').lean() : null;
    const { sgstPct, cgstPct } = getVendorTaxPercents(vendor?.vendorType, settings);
    const platformCommPct = pricing ? (pricing.platformCommission ?? 0) : 0;
    const currentLevel = String(vendor?.currentLevel || '').toUpperCase();
    let levelCommPct = 20; // default L3
    if (currentLevel === 'L1') levelCommPct = pricing ? (pricing.l1Commission ?? 10) : 10;
    else if (currentLevel === 'L2') levelCommPct = pricing ? (pricing.l2Commission ?? 15) : 15;
    else if (currentLevel === 'L3') levelCommPct = pricing ? (pricing.l3Commission ?? 20) : 20;

    const { net } = applyVendorDeductions(payout, { sgstPct, cgstPct, platformCommPct, levelCommPct });
    return net;
  } catch (err) {
    console.error('[visitLifecycleService] estimateVendorShare: tax cascade failed, falling back to gross payout:', err.message);
    return payout;
  }
};

const computeVisitReleaseAmount = (totalVendorShare, totalVisits, visitNumber) => {
  const total = Math.max(1, totalVisits);
  const perVisit = parseFloat((totalVendorShare / total).toFixed(2));
  if (visitNumber < total) return perVisit;

  // Last visit absorbs rounding remainder.
  const alreadyAllocated = perVisit * (total - 1);
  return parseFloat(Math.max(0, totalVendorShare - alreadyAllocated).toFixed(2));
};

/**
 * Same even split as computeVisitReleaseAmount, but over the whole GROSS amount the customer
 * owes (not just the vendor's cut) — this is what the vendor actually collects/charges for one
 * visit, and what wallet.dues/totalCashCollected must be dued against on that visit's cash
 * settlement.
 */
const computeVisitGrossAmount = (totalAmount, totalVisits, visitNumber) => {
  const total = Math.max(1, totalVisits);
  const perVisit = parseFloat((totalAmount / total).toFixed(2));
  if (visitNumber < total) return perVisit;

  const alreadyAllocated = perVisit * (total - 1);
  return parseFloat(Math.max(0, totalAmount - alreadyAllocated).toFixed(2));
};

const resetBookingForNextVisit = async (booking) => {
  booking.status = BOOKING_STATUS.AWAITING_NEXT_VISIT;
  booking.currentVisitNumber = Number(booking.currentVisitNumber || 1) + 1;
  booking.visitOtp = undefined;
  booking.paymentOtp = undefined;
  booking.journeyStartedAt = undefined;
  booking.visitedAt = undefined;
  booking.startedAt = undefined;
  booking.visitLocation = undefined;
  await booking.save();
};

/**
 * Marks an intermediate (non-final) visit's on-site work as done. Deliberately does NOT release
 * any earnings or advance to the next visit — it only flips the booking to WORK_DONE so the
 * existing "Collect Payment" card (cashCollectionController.canCollectCash on the frontend)
 * appears, exactly as it already does for a single-visit booking. Earnings only move once
 * settleIntermediateVisitPayment (below) actually runs, after the vendor collects cash or the
 * customer pays online — never at "work done" time, which is before any money has changed hands.
 *
 * Also generates the SAME completion OTP a single-visit booking generates here (see
 * completeSelfJob in vendorBookingController.js) — Reached (arrival) and Work Done are the only
 * two OTP checkpoints in the whole flow; the frontend opens OTP entry immediately after this
 * call succeeds, and confirmCashCollection (already visit-aware) verifies it and settles this
 * visit's payment in that same step, so "Collect Payment" never has to ask for its own.
 */
const markIntermediateVisitWorkDone = async ({ booking, visit, workPhotos, workDoneDetails }) => {
  if (!visit || visit.status === 'completed') {
    throw Object.assign(new Error('Invalid visit state'), { statusCode: 400 });
  }

  if (![BOOKING_STATUS.VISITED, BOOKING_STATUS.IN_PROGRESS, BOOKING_STATUS.JOURNEY_STARTED].includes(booking.status)) {
    throw Object.assign(new Error('Cannot complete visit from current booking status'), { statusCode: 400 });
  }

  const visitDoc = await BookingVisit.findById(visit._id);
  if (!visitDoc) {
    throw Object.assign(new Error('Visit not found'), { statusCode: 404 });
  }

  visitDoc.workDoneAt = new Date();
  const uploadedWorkPhotos = workPhotos ? await uploadBookingPhotos(workPhotos) : null;
  if (uploadedWorkPhotos) visitDoc.workPhotos = uploadedWorkPhotos;
  await visitDoc.save();

  if (uploadedWorkPhotos) booking.workPhotos = uploadedWorkPhotos;
  if (workDoneDetails && typeof workDoneDetails === 'object') {
    booking.workDoneDetails = {
      ...(booking.workDoneDetails || {}),
      ...workDoneDetails
    };
    booking.markModified('workDoneDetails');
  }
  booking.status = BOOKING_STATUS.WORK_DONE;

  const { isAdminNoOtpBooking } = require('../utils/adminNoOtp');
  if (isAdminNoOtpBooking(booking)) {
    booking.paymentOtp = undefined;
    booking.customerConfirmationOTP = undefined;
  } else {
    const payOtp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
    booking.paymentOtp = payOtp;
    booking.customerConfirmationOTP = payOtp;
  }

  await booking.save();

  const totalVisits = resolveTotalVisits(booking);
  let vendorShare = Number(booking.vendorShare) || 0;
  if (!vendorShare) {
    vendorShare = await estimateVendorShare(booking);
    booking.vendorShare = vendorShare;
    await booking.save();
  }
  const amountDue = computeVisitGrossAmount(Number(booking.finalAmount) || 0, totalVisits, visitDoc.visitNumber);

  const visits = await getVisitsForBooking(booking._id);
  const visitSummary = buildVisitSummary(booking.toObject(), visits);

  return { booking, visit: visitDoc, visitSummary, amountDue };
};

/**
 * Settles an intermediate visit's payment — called once the vendor has actually collected cash
 * (OTP-confirmed) or the customer has paid online, via cashCollectionController's existing
 * initiate/confirm endpoints when they detect a multi-visit booking mid-way through. Applies the
 * exact same cash-vs-online wallet rule as a whole booking's final settlement (see
 * commissionService.applyVendorWalletSettlement), records the same ledger transaction types so
 * they read identically in the vendor's earnings history, marks this visit completed, and
 * advances the booking to the next visit.
 */
const settleIntermediateVisitPayment = async ({ booking, visit, isCash, grossAmount }) => {
  const totalVisits = resolveTotalVisits(booking);
  let vendorShare = Number(booking.vendorShare) || 0;
  if (!vendorShare) {
    vendorShare = await estimateVendorShare(booking);
    booking.vendorShare = vendorShare;
  }
  const vendorShareAmount = computeVisitReleaseAmount(vendorShare, totalVisits, visit.visitNumber);

  // Same rule as commissionService.processBookingCompletion: a worker who physically collected
  // this visit's cash keeps it in their own wallet instead of it landing as vendor credits.
  const workerId = booking.workerId || null;
  // Workers have no wallet: cash a worker collects is the vendor's (dues / cash limit as usual).
  const isWorkerCashJob = false;

  if (booking.vendorId) {
    const { applyVendorWalletSettlement, enforceVendorCashLimit } = require('./commissionService');
    const updatedVendor = await applyVendorWalletSettlement(booking.vendorId, { isCash, grossAmount, vendorShareAmount, skipVendorCredit: isWorkerCashJob });
    if (updatedVendor) {
      await enforceVendorCashLimit(updatedVendor);

      const visitLabel = `Visit ${visit.visitNumber}/${totalVisits} — booking #${booking.bookingNumber}`;
      const intermediateAdminDue = parseFloat(Math.max(0, grossAmount - vendorShareAmount).toFixed(2));
      await Transaction.create({
        vendorId: booking.vendorId,
        bookingId: booking._id,
        zoneId: booking.zoneId || null,
        amount: isCash ? intermediateAdminDue : grossAmount,
        type: isCash ? 'cash_collection' : 'online_collection',
        status: 'completed',
        paymentMethod: isCash ? 'cash' : 'online',
        description: isCash
          ? `COD Admin Due of ₹${intermediateAdminDue} for ${visitLabel} (Cash collected: ₹${grossAmount}, Vendor Profit: ₹${vendorShareAmount})`
          : `Online payment of ₹${grossAmount} collected for ${visitLabel}`,
        metadata: { visitId: visit._id, visitNumber: visit.visitNumber, totalVisits, vendorShareAmount, adminDue: isCash ? intermediateAdminDue : 0, multiVisit: true }
      });

      if (vendorShareAmount > 0) {
        await Transaction.create({
          vendorId: booking.vendorId,
          workerId: workerId || undefined,
          bookingId: booking._id,
          zoneId: booking.zoneId || null,
          amount: vendorShareAmount,
          type: 'earnings_credit',
          status: 'completed',
          paymentMethod: 'system',
          description: isWorkerCashJob
            ? `Cash earnings ₹${vendorShareAmount} credited to worker's wallet for ${visitLabel}`
            : `Earnings ₹${vendorShareAmount} credited for ${visitLabel}`,
          metadata: { visitId: visit._id, visitNumber: visit.visitNumber, totalVisits, multiVisit: true, creditedTo: isWorkerCashJob ? 'worker' : 'vendor' }
        });
      }
    }
  }

  // Cash collected by a worker on this intermediate visit — credit their own wallet with the
  // share that was skipped above for the vendor.
  if (isWorkerCashJob && vendorShareAmount > 0) {
    const Worker = require('../models/Worker');
    const worker = await Worker.findById(workerId);
    if (worker) {
      if (!worker.wallet) worker.wallet = { balance: 0, totalWithdrawn: 0 };
      worker.wallet.balance = parseFloat(((worker.wallet.balance || 0) + vendorShareAmount).toFixed(2));
      await worker.save();
    }
  }

  const visitDoc = await BookingVisit.findById(visit._id);
  visitDoc.status = 'completed';
  visitDoc.completedAt = new Date();
  visitDoc.earningsReleasedAmount = vendorShareAmount;
  visitDoc.earningsReleasedAt = new Date();
  visitDoc.paymentMethod = isCash ? 'cash' : 'online';
  visitDoc.cashCollected = isCash;
  await visitDoc.save();

  booking.completedVisitCount = Number(booking.completedVisitCount || 0) + 1;
  booking.multiVisitReleasedAmount = parseFloat(((Number(booking.multiVisitReleasedAmount) || 0) + vendorShareAmount).toFixed(2));
  booking.multiVisitCollectedAmount = parseFloat(((Number(booking.multiVisitCollectedAmount) || 0) + grossAmount).toFixed(2));
  booking.totalVisits = totalVisits;

  await resetBookingForNextVisit(booking);

  await Vendor.findByIdAndUpdate(booking.vendorId, {
    availability: 'AVAILABLE',
    workStatus: 'available',
    availabilityStatus: 'ONLINE'
  }).catch(() => {});

  const visits = await getVisitsForBooking(booking._id);
  const visitSummary = buildVisitSummary(booking.toObject(), visits);

  return {
    booking,
    visit: visitDoc,
    visitSummary,
    grossAmount,
    vendorShareAmount,
    hasMoreVisits: true,
    nextVisitNumber: booking.currentVisitNumber
  };
};

/**
 * Closes out the FINAL visit of a multi-visit booking once the whole booking has just been
 * settled/completed by the normal single-visit-shaped completion path (cashCollectionController,
 * the online-payment webhook). Every OTHER visit is closed by settleIntermediateVisitPayment
 * above; the last one used to never go through any visit-specific write at all — the booking
 * closed, but its BookingVisit stayed 'in_progress' forever and booking.completedVisitCount never
 * reached totalVisits, so buildVisitSummary kept reporting a phantom "still owes ₹X, N of M
 * visits done" on a fully-paid, fully-closed job. No-ops for a single-visit booking.
 *
 * @param {Object} booking - mongoose Booking doc, already marked completed by the caller.
 * @param {number} totalVendorEarning - the WHOLE booking's vendor earning (e.g. VendorBill.vendorTotalEarning).
 * @param {string} paymentMethod - 'cash' | 'online', however this settlement happened.
 */
const finalizeLastVisitIfMultiVisit = async (booking, totalVendorEarning, paymentMethod) => {
  if (!isMultiVisitBooking(booking)) return;

  const finalVisit = await getCurrentVisit(booking);
  if (!finalVisit || finalVisit.status === 'completed') return;

  const alreadyReleased = Number(booking.multiVisitReleasedAmount) || 0;
  // This visit's share is whatever's left of the total after every earlier visit's release —
  // same "remainder absorbs the residual" rule computeVisitReleaseAmount uses for a mid-flow last
  // visit, just computed against the actual final vendor earning instead of an estimate.
  const thisVisitShare = Math.max(0, parseFloat((Number(totalVendorEarning) - alreadyReleased).toFixed(2)));

  await BookingVisit.updateOne(
    { _id: finalVisit._id },
    {
      $set: {
        status: 'completed',
        completedAt: new Date(),
        earningsReleasedAmount: thisVisitShare,
        earningsReleasedAt: new Date(),
        paymentMethod,
        cashCollected: paymentMethod === 'cash'
      }
    }
  );

  booking.completedVisitCount = resolveTotalVisits(booking);
  booking.multiVisitReleasedAmount = parseFloat((alreadyReleased + thisVisitShare).toFixed(2));
};

const attachVisitContextToBooking = async (bookingData) => {
  if (!bookingData?._id) return bookingData;

  let visits = [];
  if (Array.isArray(bookingData.visits) && bookingData.visits.length && bookingData.visits[0]?.visitNumber) {
    visits = bookingData.visits;
  } else {
    visits = await getVisitsForBooking(bookingData._id);
  }

  bookingData.visitSummary = buildVisitSummary(bookingData, visits);
  bookingData.visits = visits;
  return bookingData;
};

const syncVisitOnJourneyStart = async (booking, otp) => {
  if (!isMultiVisitBooking(booking)) return null;

  const visit = await BookingVisit.findOne({
    bookingId: booking._id,
    visitNumber: Number(booking.currentVisitNumber) || 1
  });

  if (!visit) return null;
  visit.status = 'on_the_way';
  visit.journeyStartedAt = new Date();
  visit.visitOtp = otp;
  await visit.save();
  return visit;
};

const syncVisitOnVerified = async (booking, location) => {
  if (!isMultiVisitBooking(booking)) return null;

  const visit = await BookingVisit.findOne({
    bookingId: booking._id,
    visitNumber: Number(booking.currentVisitNumber) || 1
  });

  if (!visit) return null;
  visit.status = 'in_progress';
  visit.visitedAt = new Date();
  visit.visitOtp = undefined;
  if (location) {
    visit.visitLocation = { ...location, verifiedAt: new Date() };
  }
  await visit.save();
  return visit;
};

module.exports = {
  VISIT_ACTIVE_STATUSES,
  isMultiVisitBooking,
  resolveTotalVisits,
  getVisitsForBooking,
  getCurrentVisit,
  isLastVisit,
  buildVisitSummary,
  resolveVisitCountFromBooking,
  estimateVendorShare,
  computeVisitReleaseAmount,
  computeVisitGrossAmount,
  markIntermediateVisitWorkDone,
  settleIntermediateVisitPayment,
  finalizeLastVisitIfMultiVisit,
  attachVisitContextToBooking,
  syncVisitOnJourneyStart,
  syncVisitOnVerified,
  resetBookingForNextVisit
};
