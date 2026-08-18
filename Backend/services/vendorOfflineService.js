const Vendor = require('../models/Vendor');
const VendorOfflineRequest = require('../models/VendorOfflineRequest');

const IST_TZ = 'Asia/Kolkata';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const ACTIVE_STATUSES = ['pending', 'approved', 'active'];
const BLOCKING_STATUSES = ['approved', 'active'];

const getISTCalendarParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  return { year: pick('year'), month: pick('month'), day: pick('day') };
};

const getTodayDateString = () => {
  const { year, month, day } = getISTCalendarParts();
  return `${year}-${month}-${day}`;
};

const compareDateStrings = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

/** Tomorrow's calendar date in IST (YYYY-MM-DD) — earliest selectable offline day */
const getMinSelectableDateString = () => {
  const today = getTodayDateString();
  const [y, m, d] = today.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + 1));
  const parts = getISTCalendarParts(utc);
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const formatWindowLabel = (doc) => {
  if (doc.type === 'hours') {
    return `${doc.startDate} · ${doc.startTime} – ${doc.endTime} (IST)`;
  }
  if (doc.startDate === doc.endDate) {
    return `${doc.startDate} · Full day (IST)`;
  }
  return `${doc.startDate} → ${doc.endDate} · Full days (IST)`;
};

const toISTOffsetString = (date) => {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}:${pick('second')}+05:30`;
};

const buildISTInstant = (dateStr, timeStr = '00:00', endOfDay = false) => {
  const [h, m] = timeStr.split(':').map(Number);
  let hh = h;
  let mm = m;
  let ss = 0;
  let ms = 0;
  if (endOfDay && timeStr === '23:59') {
    ss = 59;
    ms = 999;
  }
  const iso = `${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(3, '0')}+05:30`;
  return new Date(iso);
};

const resolveWindow = ({ type, startDate, endDate, startTime, endTime }) => {
  if (type === 'hours') {
    return {
      start: buildISTInstant(startDate, startTime || '00:00'),
      end: buildISTInstant(startDate, endTime || '23:59', true)
    };
  }
  return {
    start: buildISTInstant(startDate, '00:00'),
    end: buildISTInstant(endDate, '23:59', true)
  };
};

const windowsOverlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

const formatRequest = (doc) => ({
  id: doc._id?.toString?.() || doc._id,
  type: doc.type,
  startDate: doc.startDate,
  endDate: doc.endDate,
  startTime: doc.startTime,
  endTime: doc.endTime,
  reason: doc.reason || '',
  status: doc.status,
  adminNote: doc.adminNote || '',
  createdAt: doc.createdAt,
  reviewedAt: doc.reviewedAt,
  cancelledAt: doc.cancelledAt,
  appliedAt: doc.appliedAt,
  completedAt: doc.completedAt,
  timezone: IST_TZ,
  windowLabel: formatWindowLabel(doc),
  windowStart: doc.windowStart,
  windowEnd: doc.windowEnd,
  windowStartIST: doc.windowStart ? toISTOffsetString(doc.windowStart) : null,
  windowEndIST: doc.windowEnd ? toISTOffsetString(doc.windowEnd) : null
});

const validatePayload = async (vendorId, payload, excludeRequestId = null) => {
  const { type, startDate, endDate, startTime, endTime, reason } = payload;
  const today = getTodayDateString();
  const minSelectableDate = getMinSelectableDateString();

  if (!['full_day', 'hours'].includes(type)) {
    return { ok: false, message: 'Type must be full_day or hours.' };
  }
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
    return { ok: false, message: 'Dates must be in YYYY-MM-DD format.' };
  }
  if (compareDateStrings(startDate, today) <= 0) {
    return {
      ok: false,
      message: `You cannot schedule offline for today (${today} IST) or past dates. Earliest allowed: ${minSelectableDate}.`
    };
  }
  if (compareDateStrings(endDate, startDate) < 0) {
    return { ok: false, message: 'End date cannot be before start date.' };
  }

  if (type === 'hours') {
    if (startDate !== endDate) {
      return { ok: false, message: 'Hour-based offline must be on a single day.' };
    }
    if (!startTime || !endTime || !TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
      return { ok: false, message: 'Start and end time are required (HH:mm).' };
    }
    if (startTime >= endTime) {
      return { ok: false, message: 'End time must be after start time.' };
    }
  } else if (type === 'full_day') {
    const daySpan = Math.ceil((buildISTInstant(endDate, '23:59', true) - buildISTInstant(startDate, '00:00')) / (24 * 60 * 60 * 1000));
    if (daySpan > 31) {
      return { ok: false, message: 'Full-day offline cannot exceed 31 days.' };
    }
  }

  const window = resolveWindow({ type, startDate, endDate, startTime, endTime });

  const overlapQuery = {
    vendorId,
    status: { $in: ACTIVE_STATUSES },
    windowStart: { $ne: null },
    windowEnd: { $ne: null }
  };
  if (excludeRequestId) {
    overlapQuery._id = { $ne: excludeRequestId };
  }

  const existing = await VendorOfflineRequest.find(overlapQuery).select('windowStart windowEnd status').lean();
  for (const req of existing) {
    if (windowsOverlap(window.start, window.end, req.windowStart, req.windowEnd)) {
      return { ok: false, message: 'This window overlaps an existing pending or approved offline request.' };
    }
  }

  return {
    ok: true,
    data: {
      type,
      startDate,
      endDate,
      startTime: type === 'hours' ? startTime : null,
      endTime: type === 'hours' ? endTime : null,
      reason: (reason || '').trim().slice(0, 500),
      windowStart: window.start,
      windowEnd: window.end
    }
  };
};

const syncVendorRedis = async (vendorId, isOnline, availability) => {
  try {
    const { setVendorOnline, setVendorAvailability } = require('./redisService');
    await setVendorOnline(vendorId, isOnline);
    await setVendorAvailability(vendorId, availability);
  } catch (err) {
    console.error('[VendorOffline] Redis sync failed:', err.message);
  }
};

const applyOffline = async (vendorId, requestId) => {
  const vendor = await Vendor.findById(vendorId);
  if (!vendor) return false;

  vendor.isOnline = false;
  vendor.availability = 'OFFLINE';
  vendor.availabilityStatus = 'OFFLINE';
  vendor.lastSeenAt = new Date();
  vendor.activeOfflineRequestId = requestId;
  await vendor.save();
  await syncVendorRedis(vendorId, false, 'OFFLINE');
  return true;
};

const releaseOffline = async (vendorId) => {
  const vendor = await Vendor.findById(vendorId);
  if (!vendor) return false;

  vendor.isOnline = true;
  vendor.activeOfflineRequestId = null;
  await vendor.save();
  await Vendor.updateWorkStatus(vendorId);

  const refreshed = await Vendor.findById(vendorId).select('availability isOnline').lean();
  await syncVendorRedis(vendorId, true, refreshed?.availability || 'AVAILABLE');
  return true;
};

const ensureVendorOnlineIfAllowed = async (vendorId) => {
  const now = new Date();
  const activeWindow = await VendorOfflineRequest.findOne({
    vendorId,
    status: 'active',
    windowStart: { $lte: now },
    windowEnd: { $gt: now }
  }).select('_id').lean();

  if (activeWindow) return { changed: false, isOnline: false, reason: 'scheduled_offline' };

  const blocking = await VendorOfflineRequest.findOne({
    vendorId,
    status: { $in: BLOCKING_STATUSES },
    windowStart: { $lte: now },
    windowEnd: { $gt: now }
  }).select('_id status').lean();

  if (blocking) {
    if (blocking.status === 'approved') {
      await VendorOfflineRequest.findByIdAndUpdate(blocking._id, {
        $set: { status: 'active', appliedAt: now }
      });
      await applyOffline(vendorId, blocking._id);
      return { changed: true, isOnline: false, reason: 'offline_applied' };
    }
    return { changed: false, isOnline: false, reason: 'scheduled_offline' };
  }

  const vendor = await Vendor.findById(vendorId).select('isOnline activeOfflineRequestId').lean();
  if (!vendor) return { changed: false, isOnline: false };

  if (vendor.activeOfflineRequestId) {
    await Vendor.findByIdAndUpdate(vendorId, { $set: { activeOfflineRequestId: null } });
  }

  if (vendor.isOnline) {
    return { changed: false, isOnline: true, reason: 'already_online' };
  }

  await releaseOffline(vendorId);
  return { changed: true, isOnline: true, reason: 'auto_online' };
};

const getVendorOfflineSummary = async (vendorId) => {
  const now = new Date();
  const [requests, activeRequest] = await Promise.all([
    VendorOfflineRequest.find({ vendorId })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    VendorOfflineRequest.findOne({
      vendorId,
      status: { $in: ['active', 'approved'] },
      windowEnd: { $gt: now }
    })
      .sort({ windowStart: 1 })
      .lean()
  ]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const nextApproved = requests.find((r) => r.status === 'approved' && r.windowStart > now) || null;

  return {
    requests: requests.map(formatRequest),
    pendingCount,
    activeRequest: activeRequest ? formatRequest(activeRequest) : null,
    nextApproved: nextApproved ? formatRequest(nextApproved) : null,
    today: getTodayDateString(),
    minSelectableDate: getMinSelectableDateString(),
    timezone: IST_TZ
  };
};

const processScheduledOfflineWindows = async () => {
  const now = new Date();

  const toActivate = await VendorOfflineRequest.find({
    status: 'approved',
    windowStart: { $lte: now },
    windowEnd: { $gt: now }
  }).lean();

  for (const req of toActivate) {
    const updated = await VendorOfflineRequest.findOneAndUpdate(
      { _id: req._id, status: 'approved' },
      { $set: { status: 'active', appliedAt: now } },
      { new: true }
    );
    if (updated) {
      await applyOffline(req.vendorId, req._id);
      console.log(`[VendorOffline] Applied offline window for vendor ${req.vendorId} (request ${req._id})`);
    }
  }

  const toComplete = await VendorOfflineRequest.find({
    status: { $in: ['active', 'approved'] },
    windowEnd: { $lte: now }
  }).lean();

  for (const req of toComplete) {
    await VendorOfflineRequest.findByIdAndUpdate(req._id, {
      $set: { status: 'completed', completedAt: now }
    });

    const vendor = await Vendor.findById(req.vendorId).select('activeOfflineRequestId').lean();
    if (vendor?.activeOfflineRequestId?.toString() === req._id.toString()) {
      await releaseOffline(req.vendorId);
      console.log(`[VendorOffline] Released vendor ${req.vendorId} after window ended (${req._id})`);
    }
  }
};

const adminReview = async ({ requestId, action, adminId, adminNote }) => {
  const request = await VendorOfflineRequest.findById(requestId);
  if (!request) {
    return { ok: false, status: 404, message: 'Request not found.' };
  }

  const now = new Date();

  if (action === 'approve') {
    if (request.status !== 'pending') {
      return { ok: false, status: 400, message: 'Only pending requests can be approved.' };
    }
    request.status = 'approved';
    request.adminNote = (adminNote || '').trim();
    request.reviewedBy = adminId;
    request.reviewedAt = now;
    await request.save();

    if (request.windowStart <= now && request.windowEnd > now) {
      request.status = 'active';
      request.appliedAt = now;
      await request.save();
      await applyOffline(request.vendorId, request._id);
    }
    return { ok: true, request };
  }

  if (action === 'reject') {
    if (request.status !== 'pending') {
      return { ok: false, status: 400, message: 'Only pending requests can be rejected.' };
    }
    request.status = 'rejected';
    request.adminNote = (adminNote || '').trim();
    request.reviewedBy = adminId;
    request.reviewedAt = now;
    await request.save();
    return { ok: true, request };
  }

  if (action === 'cancel') {
    if (!['approved', 'active'].includes(request.status)) {
      return { ok: false, status: 400, message: 'Only approved or active requests can be cancelled.' };
    }
    const wasActive = request.status === 'active';
    request.status = 'cancelled';
    request.adminNote = (adminNote || '').trim();
    request.cancelledBy = adminId;
    request.cancelledAt = now;
    await request.save();

    const vendor = await Vendor.findById(request.vendorId).select('activeOfflineRequestId').lean();
    const isApplied =
      wasActive ||
      vendor?.activeOfflineRequestId?.toString() === request._id.toString() ||
      (request.windowStart <= now && request.windowEnd > now);

    if (isApplied) {
      await releaseOffline(request.vendorId);
    }
    return { ok: true, request };
  }

  return { ok: false, status: 400, message: 'Invalid action.' };
};

module.exports = {
  getTodayDateString,
  getMinSelectableDateString,
  resolveWindow,
  validatePayload,
  formatRequest,
  applyOffline,
  releaseOffline,
  ensureVendorOnlineIfAllowed,
  getVendorOfflineSummary,
  processScheduledOfflineWindows,
  adminReview,
  ACTIVE_STATUSES
};
