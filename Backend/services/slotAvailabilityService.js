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
  'accepted', 'assigned', 'visited', 'in_progress',
  'work_done', 'final_settlement', 'confirmed'
];

/** Parse "11:00", "11:00 AM" or "2:30 PM" on a given date into a Date. */
const parseSlotTime = (scheduledDate, timeStr) => {
  const date = new Date(scheduledDate);
  if (isNaN(date.getTime())) return new Date();

  let hours = 0;
  let minutes = 0;
  if (typeof timeStr === 'string') {
    const clean = timeStr.trim().toUpperCase();
    const isPM = clean.includes('PM');
    const isAM = clean.includes('AM');
    const parts = clean.replace(/[AP]M/, '').trim().split(':');
    hours = parseInt(parts[0], 10) || 0;
    if (parts.length >= 2) minutes = parseInt(parts[1], 10) || 0;
    if (isPM && hours < 12) hours += 12;
    else if (isAM && hours === 12) hours = 0;
  }
  date.setHours(hours, minutes, 0, 0);
  return date;
};

const getBusyBufferMs = async () => {
  const Settings = mongoose.model('Settings');
  const globalSettings = await Settings.findOne({ type: 'global' }).lean();
  const hours = globalSettings && globalSettings.vendorBusyBufferHours !== undefined
    ? globalSettings.vendorBusyBufferHours
    : 1;
  return hours * 60 * 60 * 1000;
};

/**
 * Load, in ONE round trip for the whole day, what each vendor's capacity and commitments are.
 * Callers then evaluate as many slots as they like against this snapshot in memory.
 */
const loadDayContext = async (vendorIds, scheduledDate) => {
  const Booking = mongoose.model('Booking');
  const Worker = mongoose.model('Worker');

  const ids = vendorIds.map((id) =>
    typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id
  );

  const startOfDay = new Date(scheduledDate);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(scheduledDate);
  endOfDay.setHours(23, 59, 59, 999);

  const [workers, bookings, busyBufferMs] = await Promise.all([
    Worker.find({ vendorId: { $in: ids }, status: 'ONLINE', isDeleted: { $ne: true } })
      .select('_id vendorId').lean(),
    Booking.find({
      vendorId: { $in: ids },
      status: { $in: ACTIVE_STATUSES },
      scheduledDate: { $gte: startOfDay, $lte: endOfDay }
    }).select('vendorId workerId scheduledDate scheduledTime timeSlot').lean(),
    getBusyBufferMs()
  ]);

  const workersByVendor = new Map();
  const bookingsByVendor = new Map();
  for (const id of vendorIds) {
    workersByVendor.set(String(id), []);
    bookingsByVendor.set(String(id), []);
  }
  for (const w of workers) {
    const key = String(w.vendorId);
    if (workersByVendor.has(key)) workersByVendor.get(key).push(String(w._id));
  }
  for (const b of bookings) {
    const key = String(b.vendorId);
    if (bookingsByVendor.has(key)) bookingsByVendor.get(key).push(b);
  }

  return { workersByVendor, bookingsByVendor, busyBufferMs };
};

/**
 * Is this one vendor free for the requested window, given the day snapshot?
 * Pure — no I/O — so it can be run across every slot cheaply.
 */
const isVendorFreeForWindow = (vendorId, ctx, requestedStart, requestedEnd) => {
  const key = String(vendorId);
  const workerIds = ctx.workersByVendor.get(key) || [];
  const dayBookings = ctx.bookingsByVendor.get(key) || [];

  // Identity pool: the owner, plus every online worker.
  const pool = new Set(['OWNER', ...workerIds]);

  const conflicting = dayBookings.filter((job) => {
    const jobStart = parseSlotTime(job.scheduledDate, job.timeSlot?.start || job.scheduledTime);
    const jobEnd = job.timeSlot?.end
      ? parseSlotTime(job.scheduledDate, job.timeSlot.end)
      : jobStart;
    const bufferedJobStart = new Date(jobStart.getTime() - ctx.busyBufferMs);
    return requestedStart <= jobEnd && bufferedJobStart <= requestedEnd;
  });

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
  const start = parseSlotTime(scheduledDate, timeSlot?.start || scheduledTime);
  const end = timeSlot?.end ? parseSlotTime(scheduledDate, timeSlot.end) : start;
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
    const start = parseSlotTime(date, slot.start);
    const end = slot.end ? parseSlotTime(date, slot.end) : start;
    const freeVendorCount = vendorIds.filter((id) =>
      isVendorFreeForWindow(id, ctx, start, end)
    ).length;

    return { ...slot, available: freeVendorCount > 0, freeVendorCount };
  });
};

module.exports = {
  ACTIVE_STATUSES,
  parseSlotTime,
  loadDayContext,
  isVendorFreeForWindow,
  getFreeVendorsForSlot,
  getDaySlotAvailability
};
