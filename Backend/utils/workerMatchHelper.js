/**
 * Whether a vendor has at least one worker who could actually be assigned this booking.
 *
 * A vendor with zero workers overall obviously has nobody to hand a job to. But a vendor CAN have
 * workers registered and still have nobody eligible for THIS booking — e.g. all their workers are
 * Plumbers and this booking is Electrician work. `Booking Details`' own "Assign Worker" button is
 * already hidden in that case (Frontend/src/modules/vendor/pages/BookingDetails/index.jsx filters
 * its own `hasWorkers` by `serviceCategories`), so the vendor is only ever offered "Do it Myself".
 * Every place on the backend that pre-decides `isSelfJob` for a zero-eligible-worker vendor must
 * use the same category-aware check, or the vendor ends up stuck looking at a "Not yet assigned"
 * card with a manual "Do it Myself" button to click for a choice that was never real to begin with.
 */
const hasEligibleWorkerForBooking = async (vendorId, booking) => {
  const Worker = require('../models/Worker');
  const query = { vendorId, isDeleted: { $ne: true } };

  const categoryId = booking?.categoryId?._id || booking?.categoryId;
  // No categoryId on the booking at all (older bookings) — fall back to "has any worker", the
  // same permissive default the frontend's own matcher uses when it can't compare categories.
  if (categoryId) {
    query.serviceCategories = categoryId;
  }

  return (await Worker.countDocuments(query)) > 0;
};

const bookingWindowsConflict = (first, second, busyBufferMs = 0) => {
  const { resolveWindow } = require('../services/slotAvailabilityService');
  const firstWindow = resolveWindow(first.scheduledDate, first.timeSlot, first.scheduledTime);
  const secondWindow = resolveWindow(second.scheduledDate, second.timeSlot, second.scheduledTime);
  const bufferedSecondStart = new Date(secondWindow.start.getTime() - busyBufferMs);
  const bufferedSecondEnd = new Date(secondWindow.end.getTime() + busyBufferMs);
  return firstWindow.start <= bufferedSecondEnd && bufferedSecondStart <= firstWindow.end;
};

/** Only a genuinely overlapping self-job should block assigning this booking to the owner. */
const hasConflictingSelfJobForBooking = async (vendorId, booking) => {
  const Booking = require('../models/Booking');
  const Settings = require('../models/Settings');
  const [otherJobs, settings] = await Promise.all([
    Booking.find({
      _id: { $ne: booking._id },
      vendorId,
      isSelfJob: true,
      status: { $in: ['accepted', 'assigned', 'journey_started', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed'] },
      'consultantRecommendation.submittedAt': null,
      ...(booking.bookingGroupId ? { bookingGroupId: { $ne: booking.bookingGroupId } } : {})
    }).select('scheduledDate scheduledTime timeSlot').lean(),
    Settings.findOne({ type: 'global' }).select('vendorBusyBufferHours').lean()
  ]);

  const busyBufferMs = Number(settings?.vendorBusyBufferHours ?? 1) * 60 * 60 * 1000;
  return otherJobs.some(other => bookingWindowsConflict(booking, other, busyBufferMs));
};

module.exports = {
  hasEligibleWorkerForBooking,
  bookingWindowsConflict,
  hasConflictingSelfJobForBooking
};
