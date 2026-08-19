const Booking = require('../models/Booking');
const BookingVisit = require('../models/BookingVisit');
const Service = require('../models/Service');
const ServiceWorkflow = require('../models/ServiceWorkflow');
const Vendor = require('../models/Vendor');
const Transaction = require('../models/Transaction');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../utils/constants');

const VISIT_ACTIVE_STATUSES = ['pending', 'assigned', 'on_the_way', 'in_progress'];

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
      earningsReleasedAmount: v.earningsReleasedAmount || 0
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
    const matchedPkg = service.packages.find(pkg =>
      pkg.title === bookedTitle
      || (bookedTitle && bookedTitle.includes(pkg.title))
      || (bookedTitle && pkg.title && bookedTitle.endsWith(` - ${pkg.title}`))
    );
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
  const { resolvePricingRow } = require('../utils/pricingResolver');
  const pricings = await PricingConfig.find({ serviceId: booking.serviceId, isActive: { $ne: false } }).lean();
  const pricing = pricings.length ? resolvePricingRow(pricings, booking) : null;

  let payout = 0;
  const serviceDoc = await Service.findById(booking.serviceId).select('packages serviceGroups serviceType').lean();
  const bookedTitle = booking.bookedItems?.[0]?.card?.title || booking.bookedItems?.[0]?.title;

  if (serviceDoc && bookedTitle) {
    const matchedPkg = (serviceDoc.packages || []).find(pkg =>
      pkg.title === bookedTitle || bookedTitle.includes(pkg.title)
    );
    if (matchedPkg?.vendorPayout) {
      payout = Number(matchedPkg.vendorPayout);
    }
  }

  if (!payout && pricing?.vendorPayoutBase) {
    payout = Number(pricing.vendorPayoutBase);
  }

  if (!payout) {
    const amount = Number(booking.originalAmount || booking.finalAmount || booking.basePrice || 0);
    payout = parseFloat((amount * 0.7).toFixed(2));
  }

  return payout;
};

const computeVisitReleaseAmount = (totalVendorShare, totalVisits, visitNumber) => {
  const total = Math.max(1, totalVisits);
  const perVisit = parseFloat((totalVendorShare / total).toFixed(2));
  if (visitNumber < total) return perVisit;

  // Last visit absorbs rounding remainder.
  const alreadyAllocated = perVisit * (total - 1);
  return parseFloat(Math.max(0, totalVendorShare - alreadyAllocated).toFixed(2));
};

const releaseVisitEarnings = async (booking, visit, amount) => {
  if (!amount || amount <= 0 || !booking.vendorId) {
    return { released: 0 };
  }

  const vendor = await Vendor.findById(booking.vendorId);
  if (!vendor) return { released: 0 };

  if (!vendor.wallet) {
    vendor.wallet = { dues: 0, earnings: 0, credits: 0, heldCredits: 0, totalCashCollected: 0, totalWithdrawn: 0, totalSettled: 0, cashLimit: 10000 };
  }

  const creditsToAdd = parseFloat((amount / 10).toFixed(4));
  vendor.wallet.credits = parseFloat(((vendor.wallet.credits || 0) + creditsToAdd).toFixed(4));
  vendor.wallet.earnings = parseFloat((vendor.wallet.credits * 10).toFixed(2));
  await vendor.save();

  await Transaction.create({
    vendorId: booking.vendorId,
    bookingId: booking._id,
    zoneId: booking.zoneId || null,
    amount,
    type: 'earnings_credit',
    status: 'completed',
    paymentMethod: 'system',
    description: `Visit ${visit.visitNumber}/${booking.totalVisits} earnings released (₹${amount}) for booking #${booking.bookingNumber}`,
    metadata: {
      visitId: visit._id,
      visitNumber: visit.visitNumber,
      multiVisit: true
    }
  });

  return { released: amount, creditsAdded: creditsToAdd };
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

const completeIntermediateVisit = async ({
  booking,
  visit,
  workPhotos,
  workDoneDetails,
  vendorId,
  isWorkerRole
}) => {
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

  const totalVisits = resolveTotalVisits(booking);
  let vendorShare = Number(booking.vendorShare) || 0;
  if (!vendorShare) {
    vendorShare = await estimateVendorShare(booking);
    booking.vendorShare = vendorShare;
  }

  const releaseAmount = computeVisitReleaseAmount(vendorShare, totalVisits, visitDoc.visitNumber);
  await releaseVisitEarnings(booking, visitDoc, releaseAmount);

  visitDoc.status = 'completed';
  visitDoc.workDoneAt = new Date();
  visitDoc.completedAt = new Date();
  visitDoc.earningsReleasedAmount = releaseAmount;
  visitDoc.earningsReleasedAt = new Date();
  if (workPhotos) visitDoc.workPhotos = workPhotos;
  await visitDoc.save();

  booking.completedVisitCount = Number(booking.completedVisitCount || 0) + 1;
  booking.multiVisitReleasedAmount = parseFloat(((Number(booking.multiVisitReleasedAmount) || 0) + releaseAmount).toFixed(2));
  booking.totalVisits = totalVisits;

  if (workPhotos) booking.workPhotos = workPhotos;
  if (workDoneDetails && typeof workDoneDetails === 'object') {
    booking.workDoneDetails = {
      ...(booking.workDoneDetails || {}),
      ...workDoneDetails,
      lastCompletedVisit: visitDoc.visitNumber
    };
    booking.markModified('workDoneDetails');
  }

  await resetBookingForNextVisit(booking);

  const actualVendorId = isWorkerRole ? booking.vendorId : vendorId;
  if (actualVendorId && !isWorkerRole) {
    await Vendor.findByIdAndUpdate(actualVendorId, {
      availability: 'AVAILABLE',
      workStatus: 'available',
      availabilityStatus: 'ONLINE'
    });
  }

  const visits = await getVisitsForBooking(booking._id);
  const visitSummary = buildVisitSummary(booking.toObject(), visits);

  return {
    booking,
    visit: visitDoc,
    visitSummary,
    releaseAmount,
    hasMoreVisits: true,
    nextVisitNumber: booking.currentVisitNumber
  };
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
  releaseVisitEarnings,
  completeIntermediateVisit,
  attachVisitContextToBooking,
  syncVisitOnJourneyStart,
  syncVisitOnVerified,
  resetBookingForNextVisit
};
