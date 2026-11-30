const mongoose = require('mongoose');

/**
 * Slot availability.
 *
 * A vendor can run several jobs at once only if they have the people for it: the owner counts
 * as one "identity", and every currently-ONLINE worker counts as one more. An existing booking
 * consumes one identity for the window it occupies (widened by the admin's Booking Lock Window,
 * `vendorBusyBufferHours`). A vendor is free for a requested slot if at least one identity is
 * left over.
 *
 * This is the single implementation of that rule. locationService.filterConflictVendors — which
 * runs during booking creation — delegates here, so what the slot picker shows a customer and
 * what the booking path enforces can never disagree.
 */

const ACTIVE_STATUSES = [
  'accepted', 'assigned', 'journey_started', 'visited', 'in_progress',
  'work_done', 'final_settlement', 'confirmed'
];

/**
 * Parse "11:00", "11:00 AM" or "2:30 PM" on a given date into a Date.
 * Returns null when the string is not a clock time.
 *
 * This used to coerce anything at all into a time, which was actively dangerous because
 * instant bookings store timeSlot { start: "Now", end: "45 mins" }:
 *   "Now"     -> parseInt("NOW") = NaN -> 0  -> midnight
 *   "45 mins" -> parseInt("45 MINS") = 45    -> setHours(45) -> 9 PM the NEXT day
 * so every instant job looked like a 45-hour block and made the vendor appear busy for two
 * days in every conflict check. Refusing to parse is what lets callers fall back sanely.
 */
const TIME_RE = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i;

const parseSlotTime = (scheduledDate, timeStr) => {
  const date = new Date(scheduledDate);
  if (isNaN(date.getTime())) return null;
  if (typeof timeStr !== 'string') return null;

  const match = timeStr.trim().toUpperCase().match(TIME_RE);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3];

  if (Number.isNaN(hours) || hours > 23 || minutes > 59) return null;
  if (meridiem === 'PM' && hours < 12) hours += 12;
  else if (meridiem === 'AM' && hours === 12) hours = 0;
  if (hours > 23) return null;

  date.setHours(hours, minutes, 0, 0);
  return date;
};

/**
 * The real [start, end] a job or request occupies.
 *
 * Falls back, in order: the parsed timeSlot, then the parsed scheduledTime, then the
 * scheduledDate's own time-of-day (which is when an ASAP booking was actually created). An
 * unparseable or missing end becomes start + DEFAULT_JOB_MINUTES rather than an arbitrary hour.
 */
const DEFAULT_JOB_MINUTES = 60;

/**
 * "45 mins", "2 hrs", "1 hr 30 min" -> minutes. Returns null when it isn't a duration.
 * An instant booking's timeSlot.end is a duration, not a clock time, so reading it as one is
 * both more faithful than the flat default and the reason it must never reach parseSlotTime.
 */
const DURATION_RE = /(\d+(?:\.\d+)?)\s*(hours|hour|hrs|hr|h|minutes|minute|mins|min|m)\b/gi;

const parseDurationMinutes = (str) => {
  if (typeof str !== 'string') return null;
  let minutes = 0;
  let matched = false;
  for (const m of str.toLowerCase().matchAll(DURATION_RE)) {
    const value = parseFloat(m[1]);
    if (Number.isNaN(value)) continue;
    matched = true;
    minutes += m[2].startsWith('h') ? value * 60 : value;
  }
  return matched && minutes > 0 ? minutes : null;
};

const resolveWindow = (scheduledDate, timeSlot, scheduledTime) => {
  // When nothing parses, the scheduledDate's own time-of-day is the honest answer: for an ASAP
  // booking that IS the moment it was created. A missing or unusable date falls back to now.
  const fallbackStart = () => {
    const d = new Date(scheduledDate);
    return isNaN(d.getTime()) ? new Date() : d;
  };

  const start =
    parseSlotTime(scheduledDate, timeSlot?.start) ||
    parseSlotTime(scheduledDate, scheduledTime) ||
    fallbackStart();

  const parsedEnd = parseSlotTime(scheduledDate, timeSlot?.end);
  // An end that is not after the start never parsed as a real clock time for this window. (A
  // zero-length window would overlap nothing, letting the same time be booked twice.)
  if (parsedEnd && parsedEnd > start) return { start, end: parsedEnd };

  const durationMinutes = parseDurationMinutes(timeSlot?.end) || DEFAULT_JOB_MINUTES;
  return { start, end: new Date(start.getTime() + durationMinutes * 60 * 1000) };
};

/**
 * Does an existing job block the requested window? Back-to-back is allowed: a 4-5 booking does
 * not clash with a 3-4 job. `bufferMs` (the admin's Booking Lock Window) extends the job
 * backwards only, so the time just before an existing job stays locked.
 */
const windowsConflict = (requested, job, bufferMs = 0) =>
  requested.start.getTime() < job.end.getTime() &&
  job.start.getTime() - bufferMs < requested.end.getTime();

/** True for a booking tied to a real clock slot; false for instant / ASAP bookings. */
const isScheduledSlotBooking = ({ bookingType, scheduledDate, timeSlot, scheduledTime } = {}) =>
  bookingType !== 'instant' && !!scheduledDate &&
  !!(parseSlotTime(scheduledDate, timeSlot?.start) || parseSlotTime(scheduledDate, scheduledTime));

/**
 * Which `Vendor.availability` values may be offered a booking. ON_JOB describes this moment, so
 * it rules a vendor out of an instant booking only. For a scheduled slot, the slot check
 * (isVendorFreeForWindow) decides whether their other jobs leave them free at that time.
 */
const dispatchAvailability = (isScheduledSlot) =>
  isScheduledSlot ? { $in: ['AVAILABLE', 'ON_JOB'] } : 'AVAILABLE';

const getBusyBufferMs = async () => {
  const Settings = mongoose.model('Settings');
  const globalSettings = await Settings.findOne({ type: 'global' }).lean();
  const hours = globalSettings && globalSettings.vendorBusyBufferHours !== undefined
    ? globalSettings.vendorBusyBufferHours
    : 1;
  return hours * 60 * 60 * 1000;
};

const dateKeyInIndia = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};

/** 'YYYY-MM-DD' of the Indian calendar day `days` after today: the first day a blackout of that length lets bookings in. */
const reopenKeyAfter = (days) => {
  const todayKey = dateKeyInIndia(new Date());
  return new Date(Date.parse(`${todayKey}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
};

/** The instant a slot starts, read as Indian time: the day of `scheduledDate` plus a '14:30' / '2:30 PM' clock. */
const slotStartInIndia = (scheduledDate, timeText) => {
  const key = dateKeyInIndia(scheduledDate);
  if (!key) return null;
  const m = typeof timeText === 'string' ? timeText.trim().toUpperCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/) : null;
  let h = 0;
  let min = 0;
  if (m) {
    h = parseInt(m[1], 10);
    min = m[2] ? parseInt(m[2], 10) : 0;
    if (m[3] === 'PM' && h < 12) h += 12;
    else if (m[3] === 'AM' && h === 12) h = 0;
    if (h > 23 || min > 59) { h = 0; min = 0; }
  }
  return new Date(`${key}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+05:30`);
};

/**
 * Is this slot closed by the zone's rule? Pure, so a whole day of slots can be checked against one rule.
 *
 * A rule with `blockedUntil` closes every slot that STARTS before that moment (set when the admin saved:
 * save time + days x 24 h) and switches itself off after it. A rule saved before that field existed keeps
 * the old behaviour: the next N Indian calendar days.
 */
const evaluateZoneSlotRule = (rule, scheduledDate, slotTime, now = new Date()) => {
  const days = Math.max(0, Math.min(90, Math.floor(Number(rule?.days) || 0)));
  const message = String(rule?.message || '').trim();
  const off = { blocked: false, days: 0, message, reopensOn: null, reopensAt: null };
  if (!days || !scheduledDate) return off;

  if (rule.blockedUntil) {
    const until = new Date(rule.blockedUntil);
    if (Number.isNaN(until.getTime()) || until <= now) return off; // the time has passed: back to normal
    const start = slotStartInIndia(scheduledDate, slotTime);
    return { blocked: !!start && start < until, days, message, reopensOn: null, reopensAt: until.toISOString() };
  }

  const reopensOn = reopenKeyAfter(days);
  const targetKey = dateKeyInIndia(scheduledDate);
  const todayKey = dateKeyInIndia(now);
  if (!targetKey || !todayKey) return { blocked: false, days, message, reopensOn, reopensAt: null };
  const dayOffset = Math.floor((Date.parse(`${targetKey}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86400000);
  return { blocked: dayOffset >= 0 && dayOffset < days, days, message, reopensOn, reopensAt: null };
};

const getZoneSlotRule = async (zoneId) => {
  if (!zoneId) return null;
  const Settings = mongoose.model('Settings');
  const settings = await Settings.findOne({ type: 'global' }).select('zoneSlotBookingDays').lean();
  return (settings?.zoneSlotBookingDays || []).find((item) => String(item.zoneId) === String(zoneId)) || null;
};

/** Admin-controlled zone-wide closure. `slotTime` ('14:30' or '2:30 PM') makes it exact to the minute. */
const getZoneSlotBookingBlock = async (zoneId, scheduledDate, slotTime) => {
  if (!zoneId || !scheduledDate) return { blocked: false, days: 0, message: '', reopensOn: null, reopensAt: null };
  return evaluateZoneSlotRule(await getZoneSlotRule(zoneId), scheduledDate, slotTime);
};

/**
 * Load, in ONE round trip for the whole day, what each vendor's capacity and commitments are.
 * Callers then evaluate as many slots as they like against this snapshot in memory.
 */
const loadDayContext = async (vendorIds, scheduledDate) => {
  const Booking = mongoose.model('Booking');
  const Worker = mongoose.model('Worker');
  const BookingVisit = mongoose.model('BookingVisit');
  const VendorOfflineRequest = mongoose.model('VendorOfflineRequest');

  const ids = vendorIds.map((id) =>
    typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id
  );

  const startOfDay = new Date(scheduledDate);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(scheduledDate);
  endOfDay.setHours(23, 59, 59, 999);

  const [workers, bookings, awaitingVisitBookings, busyBufferMs, offlineWindows] = await Promise.all([
    Worker.find({ vendorId: { $in: ids }, status: 'ONLINE', isDeleted: { $ne: true } })
      .select('_id vendorId').lean(),
    Booking.find({
      vendorId: { $in: ids },
      status: { $in: ACTIVE_STATUSES },
      // Image-based job with a final bill sent: vendor is free for new bookings.
      'consultantRecommendation.submittedAt': null,
      scheduledDate: { $gte: startOfDay, $lte: endOfDay }
    }).select('vendorId workerId scheduledDate scheduledTime timeSlot').lean(),
    // Multi-visit bookings between visits (see resetBookingForNextVisit in
    // visitLifecycleService.js): booking.scheduledDate is frozen at visit 1's date and never
    // advances, so these can never match the range filter above on their own — the upcoming
    // visit's own BookingVisit.scheduledDate is what actually determines whether it lands on
    // the requested day. Without this, a different customer could book straight into a slot
    // already committed to an in-progress multi-visit booking.
    Booking.find({
      vendorId: { $in: ids },
      status: 'awaiting_next_visit'
    }).select('vendorId workerId currentVisitNumber').lean(),
    getBusyBufferMs(),
    // A vendor's own scheduled offline time (see OfflineSchedule.jsx / vendorOfflineService.js) —
    // 'approved' covers a future window that hasn't started yet (still visible to booking
    // matching right now, unlike vendor.isOnline which only flips when the window actually
    // starts), 'active' covers one currently in progress. Rejected/cancelled/completed/pending
    // don't block — pending hasn't been approved by admin yet.
    VendorOfflineRequest.find({
      vendorId: { $in: ids },
      status: { $in: ['approved', 'active'] },
      windowStart: { $lte: endOfDay },
      windowEnd: { $gte: startOfDay }
    }).select('vendorId windowStart windowEnd').lean()
  ]);

  let awaitingVisitAsBookings = [];
  if (awaitingVisitBookings.length > 0) {
    const visits = await BookingVisit.find({
      bookingId: { $in: awaitingVisitBookings.map((b) => b._id) },
      scheduledDate: { $gte: startOfDay, $lte: endOfDay }
    }).select('bookingId visitNumber scheduledDate').lean();
    const visitByBookingId = new Map(visits.map((v) => [String(v.bookingId), v]));

    awaitingVisitAsBookings = awaitingVisitBookings
      .map((b) => {
        const visit = visitByBookingId.get(String(b._id));
        // Only the visit that's actually NEXT counts — a booking can carry BookingVisit docs for
        // later visits that happen to share this calendar day with nothing due yet.
        if (!visit || visit.visitNumber !== (Number(b.currentVisitNumber) || 1)) return null;
        return {
          vendorId: b.vendorId,
          workerId: b.workerId,
          scheduledDate: visit.scheduledDate,
          scheduledTime: null,
          timeSlot: null
        };
      })
      .filter(Boolean);
  }

  const allBookings = [...bookings, ...awaitingVisitAsBookings];

  const workersByVendor = new Map();
  const bookingsByVendor = new Map();
  const offlineWindowsByVendor = new Map();
  for (const id of vendorIds) {
    workersByVendor.set(String(id), []);
    bookingsByVendor.set(String(id), []);
    offlineWindowsByVendor.set(String(id), []);
  }
  for (const w of workers) {
    const key = String(w.vendorId);
    if (workersByVendor.has(key)) workersByVendor.get(key).push(String(w._id));
  }
  for (const b of allBookings) {
    const key = String(b.vendorId);
    if (bookingsByVendor.has(key)) bookingsByVendor.get(key).push(b);
  }
  for (const w of offlineWindows) {
    const key = String(w.vendorId);
    if (offlineWindowsByVendor.has(key)) offlineWindowsByVendor.get(key).push(w);
  }

  return { workersByVendor, bookingsByVendor, offlineWindowsByVendor, busyBufferMs };
};

/**
 * Is this one vendor free for the requested window, given the day snapshot?
 * Pure — no I/O — so it can be run across every slot cheaply.
 */
const isVendorFreeForWindow = (vendorId, ctx, requestedStart, requestedEnd) => {
  const key = String(vendorId);

  // A scheduled offline window blocks the whole business for its duration — unlike a booking,
  // it isn't one worker's job, so it isn't just one identity out of the pool; no identity is
  // available for that window at all.
  const offlineWindows = ctx.offlineWindowsByVendor?.get(key) || [];
  const isOffline = offlineWindows.some((w) => requestedStart < w.windowEnd && w.windowStart < requestedEnd);
  if (isOffline) return false;

  const workerIds = ctx.workersByVendor.get(key) || [];
  const dayBookings = ctx.bookingsByVendor.get(key) || [];

  // Identity pool: the owner, plus every online worker.
  const pool = new Set(['OWNER', ...workerIds]);

  const requested = { start: requestedStart, end: requestedEnd };
  const conflicting = dayBookings.filter((job) => windowsConflict(
    requested,
    resolveWindow(job.scheduledDate, job.timeSlot, job.scheduledTime),
    ctx.busyBufferMs
  ));

  // Bookings pinned to a specific worker consume exactly that identity — they never block
  // the owner or a different worker.
  for (const job of conflicting) {
    if (job.workerId) pool.delete(String(job.workerId));
  }
  // Unassigned bookings then consume whatever generic identity remains (owner preferred).
  for (const job of conflicting) {
    if (job.workerId) continue;
    if (pool.size === 0) break;
    const next = pool.has('OWNER') ? 'OWNER' : pool.values().next().value;
    pool.delete(next);
  }

  return pool.size > 0;
};

/**
 * Which of these vendors are free for one specific slot?
 * @returns {Promise<string[]>} ids of free vendors
 */
const getFreeVendorsForSlot = async (vendorIds, scheduledDate, timeSlot, scheduledTime) => {
  if (!vendorIds || vendorIds.length === 0) return [];
  const ctx = await loadDayContext(vendorIds, scheduledDate);
  const { start, end } = resolveWindow(scheduledDate, timeSlot, scheduledTime);
  return vendorIds.filter((id) => isVendorFreeForWindow(id, ctx, start, end));
};

/**
 * Availability for a whole day's worth of slots, in one DB round trip.
 *
 * @param {string[]} vendorIds  - eligible vendors (from vendorMatchService)
 * @param {Date|string} date
 * @param {Array<{start: string, end: string}>} slots
 * @returns {Promise<Array<{start, end, available: boolean, freeVendorCount: number}>>}
 */
const getDaySlotAvailability = async (vendorIds, date, slots) => {
  if (!Array.isArray(slots) || slots.length === 0) return [];

  // No eligible vendor at all — every slot is unavailable, and there is nothing to load.
  if (!vendorIds || vendorIds.length === 0) {
    return slots.map((s) => ({ ...s, available: false, freeVendorCount: 0 }));
  }

  const ctx = await loadDayContext(vendorIds, date);

  return slots.map((slot) => {
    const { start, end } = resolveWindow(date, slot, slot.start);
    const freeVendorCount = vendorIds.filter((id) =>
      isVendorFreeForWindow(id, ctx, start, end)
    ).length;

    return { ...slot, available: freeVendorCount > 0, freeVendorCount };
  });
};

module.exports = {
  ACTIVE_STATUSES,
  getZoneSlotBookingBlock,
  getZoneSlotRule,
  evaluateZoneSlotRule,
  parseSlotTime,
  parseDurationMinutes,
  resolveWindow,
  windowsConflict,
  isScheduledSlotBooking,
  dispatchAvailability,
  loadDayContext,
  isVendorFreeForWindow,
  getFreeVendorsForSlot,
  getDaySlotAvailability
};
