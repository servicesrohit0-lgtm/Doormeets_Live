const { resolveWindow } = require('../services/slotAvailabilityService');

const ONE_HOUR_MS = 60 * 60 * 1000;
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const parseClock = (value) => {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const meridiem = match[3]?.toUpperCase();
  if (minute > 59 || hour > (meridiem ? 12 : 23)) return null;
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  return { hour, minute };
};

/** Resolve the customer/admin calendar slot as Asia/Kolkata regardless of server timezone. */
const resolveIndiaScheduledStart = (scheduledDate, timeSlot, scheduledTime) => {
  const date = new Date(scheduledDate);
  const clock = parseClock(timeSlot?.start) || parseClock(scheduledTime);
  if (Number.isNaN(date.getTime()) || !clock) {
    return resolveWindow(scheduledDate, timeSlot, scheduledTime).start;
  }
  const utcWallClock = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    clock.hour,
    clock.minute
  );
  return new Date(utcWallClock - INDIA_OFFSET_MS);
};

/**
 * Resolve Start Journey eligibility from the latest persisted booking/visit schedule.
 * Keeping this on the server avoids stale browser state and device-time differences after an
 * admin reschedule. For example, moving 8 PM to 2 PM moves the unlock from 7 PM to 1 PM.
 */
const getJourneyStartGate = (booking, nowMs = Date.now()) => {
  const currentVisit = booking?.visitSummary?.isMultiVisit
    ? booking?.visits?.find(
      visit => Number(visit.visitNumber) === Number(booking.visitSummary.currentVisitNumber)
    )
    : null;
  const journeyDate = currentVisit?.scheduledDate || booking?.scheduledDate;
  const isImmediateBooking = !currentVisit && (
    booking?.bookingType === 'instant' || booking?.scheduledTime === 'ASAP'
  );

  if (!journeyDate || isImmediateBooking) {
    return { journeyStartAllowed: true, journeyStartAllowedAt: null };
  }

  const scheduledStart = resolveIndiaScheduledStart(
    journeyDate,
    booking?.timeSlot,
    booking?.scheduledTime
  );
  const journeyStartAllowedAt = new Date(scheduledStart.getTime() - ONE_HOUR_MS);

  return {
    journeyStartAllowed: nowMs >= journeyStartAllowedAt.getTime(),
    journeyStartAllowedAt
  };
};

module.exports = {
  getJourneyStartGate,
  resolveIndiaScheduledStart,
  ONE_HOUR_MS,
  INDIA_OFFSET_MS
};
