const mongoose = require('mongoose');
const crypto = require('crypto');
const PaintingJob = require('../models/PaintingJob');
const { WORK_TASKS } = require('../models/PaintingJob');
const PaintingQuotation = require('../models/PaintingQuotation');
const Vendor = require('../models/Vendor');
const { createOrder, verifyPayment } = require('../services/razorpayService');
const { getZoneMatchFilter } = require('../utils/adminFilterHelper');
const { materialAmountOf } = require('../utils/paintingPayoutSplit');
const siteCheck = require('../utils/paintingSiteCheck');
const { dayKeyOf, todayKey, dateOfKey, toDayKey, log, notify, emitToVendors, maskAadhaar, settlementOf, settleJobPayout, releaseMaterialAtAdvance, materialGivenTo, releaseVendorAdvance, recoverVendorAdvance, vendorAdvanceGivenTo } = require('../services/paintingJobService');

/**
 * The painting work after the customer accepted a quotation — see models/PaintingJob.js for the
 * stages. One controller for the three sides (admin / vendor / customer) so the rules sit together.
 */

const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fail = (res, code, message) => res.status(code).json({ success: false, message });
const adminName = (req) => req.user?.name || 'Admin';
const photoUrl = (f) => f?.secure_url || f?.path || f?.location || null;
const parseJson = (v, fallback) => {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};

const QUOTE_FIELDS = 'status summary calculation rooms categoryBreakdown additionalCharges painterDays jobStartDate gst discount customerConfirmedAt approvedAt';

/**
 * The part of the quotation that is real work: walls the vendor measured (and that are to be painted)
 * and a ceiling that has an area. The survey template lists every room of the property (Kitchen,
 * Bathroom …) even when the vendor measured only one — those empty rooms are not part of the job.
 */
const isMeasuredWall = (w) => w && w.paintingRequired !== false && (Number(w.netArea) > 0 || (Number(w.width) || 0) * (Number(w.height) || 0) > 0);
const isMeasuredCeiling = (c) => c?.included && c.paintingRequired !== false && (Number(c.area) > 0 || (Number(c.length) || 0) * (Number(c.width) || 0) > 0);
const measuredRooms = (quotation) => (quotation?.rooms || [])
  .map((r) => (r?.toObject ? r.toObject() : r))
  .map((r) => ({ ...r, walls: (r.walls || []).filter(isMeasuredWall), ceilingOn: isMeasuredCeiling(r.ceiling) }))
  .filter((r) => r.walls.length > 0 || r.ceilingOn);

/** The rooms / walls of the quotation, as the list the vendor ticks on the daily report. */
const workAreasOf = (quotation) => measuredRooms(quotation).map((r) => ({
  room: r.name || 'Room',
  walls: [...r.walls.map((w) => w.name || 'Wall'), ...(r.ceilingOn ? ['Ceiling'] : [])],
  area: r.sqft || r.pricing?.area || 0
}));

const WP_LABEL = {
  LIGHT_WATERPROOFING: 'Light waterproofing',
  BRICK_WATERPROOFING: 'Brick waterproofing',
  TERRACE_WATERPROOFING: 'Terrace waterproofing',
  TILE_GROUTING_HEAVY: 'Tile grouting + heavy waterproofing'
};

/**
 * The work that can be ticked on "Today's work done": only what the quotation actually contains —
 * the paint (coats), putty / primer when a wall needs them or the customer added them, waterproofing,
 * the paint on doors / windows, and the customer's add-ons. Nothing the quote does not cover.
 */
const workTasksOf = (quotation) => {
  const q = quotation || {};
  const tasks = [];
  const add = (t) => { if (t && !tasks.includes(t)) tasks.push(t); };
  const rooms = measuredRooms(q);
  const walls = rooms.flatMap((r) => r.walls);
  const ceilings = rooms.filter((r) => r.ceilingOn).map((r) => r.ceiling);
  const addOnNames = (q.addOns || []).map((a) => String(a.name || '').trim()).filter(Boolean);
  const has = (re) => addOnNames.some((n) => re.test(n));

  add('Surface preparation');
  const puttyCoats = Math.max(0, ...walls.map((w) => Number(w.puttyCoats) || 0), ...ceilings.map((c) => Number(c.puttyCoats) || 0));
  if (puttyCoats >= 1) add('Putty – 1st coat');
  if (puttyCoats >= 2) add('Putty – 2nd coat');
  if (!puttyCoats && (walls.some((w) => w.repairType === 'PUTTY') || ceilings.some((c) => c.repairType === 'PUTTY') || has(/putty/i))) { add('Putty – 1st coat'); add('Putty – 2nd coat'); }
  if (walls.some((w) => w.repairType === 'PRIMER') || ceilings.some((c) => c.repairType === 'PRIMER') || has(/primer/i)) add('Primer coat');
  addOnNames.filter((n) => !/putty|primer/i.test(n)).forEach(add);
  if (rooms.some((r) => r.pricing?.brandName || r.sqft > 0)) {
    add('Paint – 1st coat');
    if (walls.some((w) => Number(w.paintCoats) !== 1) || ceilings.some((c) => Number(c.paintCoats) !== 1) || !walls.length) add('Paint – 2nd coat');
    add('Paint – final / touch-up');
  }
  walls.flatMap((w) => w.waterproofing || []).forEach((wp) => add(WP_LABEL[wp.type] || wp.type));
  walls.flatMap((w) => ['doors', 'windows'].flatMap((k) => w.deductions?.[k] || [])).filter((d) => d.paintName)
    .forEach((d) => add(`${d.paintName} – doors & windows`));
  return tasks;
};

/** What a vendor / the customer may see of the painters. */
const paintersFor = (job, who) => (job.painters || []).map((p) => ({
  _id: p._id,
  name: p.name,
  ...(who === 'user' ? {} : { phone: p.phone, aadhaarMasked: maskAadhaar(p.aadhaarNumber), aadhaarPhoto: p.aadhaarPhoto }),
  // the full Aadhaar number is for admin only (verification); the vendor and the customer never get it back
  ...(who === 'admin' ? { aadhaarNumber: p.aadhaarNumber } : {}),
  addedAt: p.addedAt
}));

const progressOf = (job) => {
  const done = (job.visits || []).filter((v) => v.status === 'done');
  const last = done.sort((a, b) => (a.dayKey < b.dayKey ? 1 : -1))[0];
  return { visitsDone: done.length, visitsTotal: (job.visits || []).length, percent: last?.report?.progressPercent || 0 };
};

const shape = (job, who) => {
  const j = job.toObject ? job.toObject() : job;
  const out = {
    ...j,
    painters: paintersFor(j, who),
    progress: progressOf(j),
    visits: (j.visits || []).slice().sort((a, b) => (a.dayKey < b.dayKey ? -1 : 1))
  };
  delete out.completion;
  out.completion = {
    requestedAt: j.completion?.requestedAt || null,
    completedAt: j.completion?.completedAt || null,
    // the customer gives this code to the painter to confirm the work is finished
    ...(who === 'user' && j.status === 'COMPLETION_PENDING' ? { otp: j.completion?.otp || null } : {})
  };
  if (who !== 'admin' && out.payout) {
    const { platformShare, platformGst, platformGstPercent, platformNet, ...mine } = out.payout;
    out.payout = who === 'vendor' ? mine : { settled: !!out.payout.settled };
  }
  if (who === 'user') delete out.materialAmount; // between the platform, the vendor and the shop
  if (who !== 'admin') {
    delete out.materialAdvance;
    delete out.vendorAdvance;
  }
  if (who !== 'admin') {
    delete out.offeredVendorIds;
    delete out.declinedVendorIds;
    delete out.timeline;
  }
  // where the vendor was is between the platform and the vendor; the vendor only learns whether it matched
  if (who !== 'admin') {
    out.visits = out.visits.map((v) => {
      if (!v.report?.geo) return v;
      const { geo, ...report } = v.report;
      return { ...v, report: who === 'vendor' ? { ...report, locationFlag: siteCheck.isFlagged(geo) } : report };
    });
  }
  if (who === 'vendor' && !['SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING', 'COMPLETED'].includes(j.status)) {
    // an offer: no customer phone until the vendor has taken the job
    out.customerPhone = '';
  }
  return out;
};

/** Visit days from the admin: an explicit list of dates, or a start date + how many days (optionally skipping Sundays). */
const buildVisitDays = ({ visitDates, startDate, numberOfVisits, skipSundays }) => {
  let keys = [];
  if (Array.isArray(visitDates) && visitDates.length) {
    keys = visitDates.map(toDayKey).filter(Boolean);
  } else {
    const start = toDayKey(startDate);
    const n = Math.min(120, Math.max(0, parseInt(numberOfVisits, 10) || 0));
    if (start && n) {
      let d = dateOfKey(start);
      while (keys.length < n) {
        const key = dayKeyOf(d);
        const isSunday = new Date(`${key}T12:00:00+05:30`).getUTCDay() === 0;
        if (!(skipSundays && isSunday)) keys.push(key);
        d = new Date(d.getTime() + 24 * 3600 * 1000);
      }
    }
  }
  return [...new Set(keys)].sort();
};

const eligibleVendorFilter = (job) => ({
  isActive: true,
  approvalStatus: 'approved',
  ...(job.zoneId ? { $or: [{ zoneId: job.zoneId }, { zoneIds: job.zoneId }] } : {})
});

// ══════════════════════════════ ADMIN ══════════════════════════════

const adminScope = async (req) => getZoneMatchFilter(req.user, 'zoneId');

const adminLoad = async (req, id) => {
  if (!OID(id)) return null;
  const scope = await adminScope(req);
  return PaintingJob.findOne({ _id: id, ...scope });
};

/** GET /api/admin/painting/jobs?status=&search= */
exports.adminList = async (req, res) => {
  try {
    const query = { ...(await adminScope(req)) };
    if (req.query.status && req.query.status !== 'all') query.status = req.query.status;
    const q = String(req.query.search || '').trim();
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$and = [...(query.$and || []), { $or: [{ jobNumber: rx }, { customerName: rx }, { customerPhone: rx }] }];
    }
    const [jobs, counts] = await Promise.all([
      PaintingJob.find(query).sort({ updatedAt: -1 }).limit(300)
        .populate('vendorId', 'name businessName phone').populate('zoneId', 'name').lean(),
      PaintingJob.aggregate([{ $match: { ...(await adminScope(req)) } }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    ]);
    res.json({
      success: true,
      data: jobs.map((j) => ({ ...shape(j, 'admin'), timeline: undefined, painters: undefined, paintersCount: (j.painters || []).length })),
      counts: Object.fromEntries(counts.map((c) => [c._id, c.n]))
    });
  } catch (error) {
    console.error('[PaintingJob] adminList error:', error);
    fail(res, 500, 'Failed to load painting jobs');
  }
};

/** GET /api/admin/painting/jobs/for-booking/:bookingId — the painting job of a survey booking (All Bookings) */
exports.adminForBooking = async (req, res) => {
  try {
    const Booking = require('../models/Booking');
    const PaintingConsultation = require('../models/PaintingConsultation');
    const booking = OID(req.params.bookingId) ? await Booking.findById(req.params.bookingId).select('consultationId isConsultation').lean() : null;
    const consultationId = booking?.consultationId
      || (await PaintingConsultation.findOne({ bookingId: req.params.bookingId }).select('_id').lean())?._id;
    if (!consultationId) return res.json({ success: true, data: null, reason: 'not_painting' });
    const consultation = await PaintingConsultation.findById(consultationId).select('status quotationId').populate('quotationId', 'status summary').lean();
    const job = await PaintingJob.findOne({ consultationId, ...(await adminScope(req)) }).select('_id jobNumber status').lean();
    res.json({
      success: true,
      data: job,
      consultation: consultation ? { _id: consultation._id, status: consultation.status, quotationId: consultation.quotationId?._id || null, quoteStatus: consultation.quotationId?.status || '', total: consultation.quotationId?.summary?.grandTotal || 0 } : null
    });
  } catch (error) {
    console.error('[PaintingJob] adminForBooking error:', error);
    fail(res, 500, 'Failed to load the painting job');
  }
};

/** GET /api/admin/painting/jobs/:id */
exports.adminGet = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    await job.populate([
      { path: 'vendorId', select: 'name businessName phone' },
      { path: 'surveyVendorId', select: 'name businessName phone' },
      { path: 'zoneId', select: 'name' },
      { path: 'offeredVendorIds', select: 'name businessName phone' },
      { path: 'quotationId', select: QUOTE_FIELDS }
    ]);
    const data = shape(job, 'admin');
    data.workAreas = workAreasOf(job.quotationId);
    try {
      const vendor = job.vendorId?._id ? await Vendor.findById(job.vendorId._id).select('vendorType currentLevel').lean() : null;
      data.settlement = await settlementOf(job, { quotation: job.quotationId, vendor });
    } catch (e) {
      console.error('[PaintingJob] settlement failed:', e.message);
    }
    try {
      // every money line of this job: the customer's online payments and the vendor payout entries
      data.ledger = await require('../models/Transaction').find({ 'metadata.paintingJobId': String(job._id) })
        .select('type amount status paymentMethod description createdAt').sort({ createdAt: 1 }).lean();
    } catch (e) {
      data.ledger = [];
    }
    res.json({ success: true, data });
  } catch (error) {
    console.error('[PaintingJob] adminGet error:', error);
    fail(res, 500, 'Failed to load the job');
  }
};

/** PUT /api/admin/painting/jobs/:id/advance  { amount } — what the customer pays before the work is assigned */
exports.adminSetAdvance = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    if (!['AWAITING_APPROVAL', 'ADVANCE_PENDING'].includes(job.status)) return fail(res, 409, 'The advance can only be set before it is paid.');
    const quotation = await PaintingQuotation.findById(job.quotationId).select('status summary calculation').lean();
    if (!quotation) return fail(res, 404, 'Quotation not found');

    const amount = money(req.body.amount);
    const total = money(quotation.summary?.grandTotal || quotation.calculation?.grandTotal || job.totalAmount);
    if (!(amount >= 0)) return fail(res, 400, 'Enter the advance amount (0 or more).');
    if (amount > total) return fail(res, 400, `The advance cannot be more than the total (₹${total}).`);

    job.totalAmount = total;
    job.advance = { amount, status: amount > 0 ? 'pending' : 'none', method: '', razorpayOrderId: null, razorpayPaymentId: null, paidAt: null };
    job.balance = { ...(job.balance?.toObject?.() || job.balance || {}), amount: money(total - amount), status: 'none' };
    job.status = amount > 0 ? 'ADVANCE_PENDING' : 'READY_TO_ASSIGN';
    log(job, 'ADMIN', adminName(req), amount > 0 ? `Advance set to ₹${amount}` : 'No advance needed', `Total ₹${total}`);
    await job.save();

    notify({
      userId: job.userId,
      title: amount > 0 ? 'Pay the advance to book your painting' : 'Your painting job is confirmed',
      message: amount > 0 ? `Pay ₹${amount} advance to confirm your painting work. Total ₹${total}.` : 'We are now assigning painters for your work.',
      relatedId: job._id,
      data: { jobId: job._id }
    });
    res.json({ success: true, message: amount > 0 ? 'Advance set. The customer can now pay it.' : 'No advance — the job is ready to assign.', data: shape(job, 'admin') });
  } catch (error) {
    console.error('[PaintingJob] adminSetAdvance error:', error);
    fail(res, 500, 'Could not set the advance');
  }
};

/** POST /api/admin/painting/jobs/:id/payments/:kind/mark-paid  { receivedBy: admin|vendor, method: cash|offline, note } — money paid outside the app */
exports.adminMarkPaid = async (req, res) => {
  try {
    const kind = req.params.kind === 'balance' ? 'balance' : 'advance';
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    if (kind === 'advance' && !(job.advance?.amount > 0 && job.advance.status !== 'paid')) return fail(res, 409, 'There is no advance waiting to be paid.');
    if (kind === 'balance' && job.status !== 'COMPLETED') return fail(res, 409, 'The balance is collected after the work is completed.');
    if (job[kind].status === 'paid') return fail(res, 409, 'Already paid.');
    // with no vendor on the job yet, only admin can have received it
    const receivedBy = req.body.receivedBy || (job.vendorId ? '' : 'admin');
    if (!['admin', 'vendor'].includes(receivedBy)) return fail(res, 400, 'Choose who received the money: admin or vendor.');
    if (receivedBy === 'vendor' && !job.vendorId) return fail(res, 400, 'No vendor is on this job yet, so the vendor cannot have received it.');

    job[kind].receivedBy = receivedBy;
    job[kind].status = 'paid';
    job[kind].method = req.body.method === 'cash' ? 'cash' : 'offline';
    job[kind].paidAt = new Date();
    job[kind].note = String(req.body.note || '').slice(0, 300);
    job[kind].markedBy = adminName(req);
    if (kind === 'advance' && job.status === 'ADVANCE_PENDING') job.status = 'READY_TO_ASSIGN';
    log(job, 'ADMIN', adminName(req), `${kind === 'advance' ? 'Advance' : 'Balance'} ₹${job[kind].amount} marked received (${job[kind].method}) — received by ${receivedBy}`, job[kind].note);
    await job.save();
    if (kind === 'advance') {
      await releaseMaterialAtAdvance(job._id); // both only if the money is with admin
      await releaseVendorAdvance(job._id);
    }
    await settleJobPayout(job); // the vendor is paid once the work is complete and everything is paid
    res.json({ success: true, message: 'Payment recorded.', data: shape(job, 'admin') });
  } catch (error) {
    console.error('[PaintingJob] adminMarkPaid error:', error);
    fail(res, 500, 'Could not record the payment');
  }
};

/** GET /api/admin/painting/jobs/:id/vendors — vendors who can be given this job (its zone) */
exports.adminEligibleVendors = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    const vendors = await Vendor.find(eligibleVendorFilter(job)).select('name businessName phone').sort({ businessName: 1, name: 1 }).limit(500).lean();
    res.json({ success: true, data: vendors });
  } catch (error) {
    console.error('[PaintingJob] adminEligibleVendors error:', error);
    fail(res, 500, 'Failed to load vendors');
  }
};

/**
 * POST /api/admin/painting/jobs/:id/dispatch
 * { mode: 'assign'|'broadcast', vendorId?, paintersPlanned, visitDates?[] | startDate + numberOfVisits + skipSundays }
 */
exports.adminDispatch = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    // Normally after the advance is paid; admin may also assign before it (the customer can still pay it later).
    const unpaid = ['AWAITING_APPROVAL', 'ADVANCE_PENDING'].includes(job.status);
    if (!['READY_TO_ASSIGN', 'OFFERED'].includes(job.status) && !unpaid) {
      return fail(res, 409, 'This job cannot be assigned now.');
    }
    if (unpaid && !req.body.assignBeforeAdvance) {
      return fail(res, 409, 'The advance is not paid yet. Confirm to assign anyway.');
    }
    const approved = await PaintingQuotation.exists({ _id: job.quotationId, status: 'ADMIN_APPROVED' });
    if (!approved) return fail(res, 409, 'Approve the quotation first (Quotations tab), then assign the work.');
    const mode = req.body.mode === 'broadcast' ? 'broadcast' : 'assign';
    const days = buildVisitDays(req.body);
    if (!days.length) return fail(res, 400, 'Set the visit days (a start date and number of visits, or pick the dates).');
    if (days[0] < todayKey()) return fail(res, 400, 'Visit days cannot be in the past.');
    const paintersPlanned = Math.max(0, Math.min(100, parseInt(req.body.paintersPlanned, 10) || 0));
    if (!paintersPlanned) return fail(res, 400, 'Enter how many painters will work.');

    let offered = [];
    if (mode === 'assign') {
      const vendorId = OID(req.body.vendorId);
      if (!vendorId) return fail(res, 400, 'Pick the vendor to assign.');
      const vendor = await Vendor.findOne({ _id: vendorId, ...eligibleVendorFilter(job) }).select('_id').lean();
      if (!vendor) return fail(res, 400, 'That vendor is not active in this job\'s zone.');
      offered = [vendorId];
    } else {
      offered = (await Vendor.find(eligibleVendorFilter(job)).select('_id').lean()).map((v) => v._id)
        .filter((id) => !(job.declinedVendorIds || []).some((d) => String(d) === String(id)));
      if (!offered.length) return fail(res, 400, 'No active vendor in this zone to broadcast to.');
    }

    job.assignMode = mode;
    job.offeredVendorIds = offered;
    job.offeredAt = new Date();
    job.vendorId = null;
    job.paintersPlanned = paintersPlanned;
    job.startDate = dateOfKey(days[0]);
    job.visits = days.map((k) => ({ date: dateOfKey(k), dayKey: k, status: 'scheduled' }));
    job.status = 'OFFERED';
    log(job, 'ADMIN', adminName(req), mode === 'assign' ? 'Offered to a vendor' : `Broadcast to ${offered.length} vendor(s)`, `${days.length} visit(s) from ${days[0]}, ${paintersPlanned} painter(s)${unpaid ? ' — advance not paid yet' : ''}`);
    await job.save();

    const msg = `Painting job ${job.jobNumber}: ${days.length} day(s) from ${days[0]}, ${paintersPlanned} painter(s). Accept it in Painting Jobs.`;
    await Promise.all(offered.map((vendorId) => notify({ vendorId, title: 'New painting job', message: msg, relatedId: job._id, data: { jobId: job._id } })));
    emitToVendors(offered, 'painting_job_offered', { jobId: job._id, jobNumber: job.jobNumber });
    res.json({ success: true, message: mode === 'assign' ? 'Sent to the vendor. They have to accept it.' : `Broadcast to ${offered.length} vendor(s). The first to accept gets it.`, data: shape(job, 'admin') });
  } catch (error) {
    console.error('[PaintingJob] adminDispatch error:', error);
    fail(res, 500, 'Could not assign the job');
  }
};

/** POST /api/admin/painting/jobs/:id/withdraw — take back an offer nobody accepted */
exports.adminWithdraw = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    if (job.status !== 'OFFERED') return fail(res, 409, 'Only an offer that is still waiting can be withdrawn.');
    job.status = 'READY_TO_ASSIGN';
    job.offeredVendorIds = [];
    log(job, 'ADMIN', adminName(req), 'Offer withdrawn');
    await job.save();
    res.json({ success: true, message: 'Offer withdrawn.', data: shape(job, 'admin') });
  } catch (error) {
    console.error('[PaintingJob] adminWithdraw error:', error);
    fail(res, 500, 'Could not withdraw the offer');
  }
};

/** PUT /api/admin/painting/jobs/:id/schedule  { visitDates[] , paintersPlanned? } — change the days still to come */
exports.adminReschedule = async (req, res) => {
  try {
    const job = await adminLoad(req, req.params.id);
    if (!job) return fail(res, 404, 'Job not found');
    if (!['OFFERED', 'SCHEDULED', 'IN_PROGRESS'].includes(job.status)) return fail(res, 409, 'The schedule cannot be changed now.');
    const wanted = buildVisitDays(req.body);
    const done = (job.visits || []).filter((v) => v.status === 'done');
    const doneKeys = new Set(done.map((v) => v.dayKey));
    const future = wanted.filter((k) => !doneKeys.has(k));
    if (future.some((k) => k < todayKey())) return fail(res, 400, 'New visit days cannot be in the past.');
    if (!done.length && !future.length) return fail(res, 400, 'Keep at least one visit day.');
    job.visits = [...done, ...future.map((k) => ({ date: dateOfKey(k), dayKey: k, status: 'scheduled' }))].sort((a, b) => (a.dayKey < b.dayKey ? -1 : 1));
    job.startDate = job.visits[0]?.date || job.startDate;
    if (req.body.paintersPlanned !== undefined) job.paintersPlanned = Math.max(0, parseInt(req.body.paintersPlanned, 10) || 0);
    log(job, 'ADMIN', adminName(req), 'Schedule changed', `${job.visits.length} visit(s)`);
    await job.save();
    if (job.vendorId) notify({ vendorId: job.vendorId, title: 'Painting schedule changed', message: `The visit days of ${job.jobNumber} were changed. Check Painting Jobs.`, relatedId: job._id, data: { jobId: job._id } });
    res.json({ success: true, message: 'Schedule saved.', data: shape(job, 'admin') });
  } catch (error) {
    console.error('[PaintingJob] adminReschedule error:', error);
    fail(res, 500, 'Could not change the schedule');
  }
};

// ══════════════════════════════ VENDOR ══════════════════════════════

const vendorMatch = (vendorId) => ({
  $or: [
    { vendorId },
    { status: 'OFFERED', offeredVendorIds: vendorId, declinedVendorIds: { $ne: vendorId } }
  ]
});

const vendorLoad = async (req) => {
  const vendorId = OID(req.user?.id || req.user?._id);
  if (!vendorId || !OID(req.params.id)) return null;
  return PaintingJob.findOne({ _id: req.params.id, ...vendorMatch(vendorId) });
};

const isMine = (job, req) => job.vendorId && String(job.vendorId) === String(req.user?.id || req.user?._id);

/** GET /api/vendor/painting-jobs */
exports.vendorList = async (req, res) => {
  try {
    const vendorId = OID(req.user?.id || req.user?._id);
    const jobs = await PaintingJob.find(vendorMatch(vendorId)).sort({ startDate: 1, updatedAt: -1 }).limit(200)
      .populate('quotationId', 'summary calculation').lean();
    res.json({ success: true, data: jobs.map((j) => shape(j, 'vendor')), today: todayKey() });
  } catch (error) {
    console.error('[PaintingJob] vendorList error:', error);
    fail(res, 500, 'Failed to load painting jobs');
  }
};

/** GET /api/vendor/painting-jobs/:id */
exports.vendorGet = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job) return fail(res, 404, 'Job not found');
    await job.populate({ path: 'quotationId', select: `${QUOTE_FIELDS} materialList` });
    const data = shape(job, 'vendor');
    if (job.status === 'OFFERED') delete data.quotationId?.materialList;
    data.workAreas = workAreasOf(job.quotationId);
    data.materialGiven = job.payout?.settled ? job.payout.materialEarly : materialGivenTo(job);
    data.advanceGiven = job.payout?.settled ? job.payout.earningEarly : vendorAdvanceGivenTo(job);
    const card = await require('../models/PaintingRateCard').getCard();
    data.vendorAdvancePercent = Number(card.payoutRules?.vendorAdvancePercent) || 0;
    const checkOn = siteCheck.rulesOf(card).enabled;
    data.locationCheck = checkOn;
    data.advanceHeld = checkOn && siteCheck.flaggedVisits(job).length > 0;
    // what the vendor will be given for the shop (what was paid, once settled)
    data.materialAmount = job.payout?.settled ? job.payout.materialAmount : materialAmountOf(job.quotationId) ?? job.materialAmount ?? 0;
    res.json({ success: true, data, today: todayKey(), tasks: workTasksOf(job.quotationId) });
  } catch (error) {
    console.error('[PaintingJob] vendorGet error:', error);
    fail(res, 500, 'Failed to load the job');
  }
};

/** POST /api/vendor/painting-jobs/:id/accept — first vendor to accept gets it */
exports.vendorAccept = async (req, res) => {
  try {
    const vendorId = OID(req.user?.id || req.user?._id);
    const job = await PaintingJob.findOneAndUpdate(
      { _id: req.params.id, status: 'OFFERED', offeredVendorIds: vendorId, declinedVendorIds: { $ne: vendorId } },
      { $set: { status: 'SCHEDULED', vendorId, acceptedAt: new Date() } },
      { new: true }
    );
    if (!job) return fail(res, 409, 'This job is no longer available.');
    const vendor = await Vendor.findById(vendorId).select('name businessName').lean();
    const name = vendor?.businessName || vendor?.name || 'Vendor';
    log(job, 'VENDOR', name, 'Vendor accepted the job');
    await job.save();
    await releaseMaterialAtAdvance(job._id); // if the advance is already in
    const others = (job.offeredVendorIds || []).filter((id) => String(id) !== String(vendorId));
    emitToVendors(others, 'painting_job_taken', { jobId: job._id });
    notify({ userId: job.userId, title: 'Painters assigned', message: `${name} will paint your home from ${dayKeyOf(job.startDate)}.`, relatedId: job._id, data: { jobId: job._id } });
    res.json({ success: true, message: 'Job accepted. Add your painters before the first day.', data: shape(job, 'vendor') });
  } catch (error) {
    console.error('[PaintingJob] vendorAccept error:', error);
    fail(res, 500, 'Could not accept the job');
  }
};

/** POST /api/vendor/painting-jobs/:id/decline */
exports.vendorDecline = async (req, res) => {
  try {
    const vendorId = OID(req.user?.id || req.user?._id);
    const job = await PaintingJob.findOne({ _id: req.params.id, status: 'OFFERED', offeredVendorIds: vendorId });
    if (!job) return fail(res, 409, 'This job is no longer available.');
    job.declinedVendorIds.addToSet(vendorId);
    const vendor = await Vendor.findById(vendorId).select('name businessName').lean();
    log(job, 'VENDOR', vendor?.businessName || vendor?.name, 'Vendor declined the job', String(req.body.reason || '').slice(0, 200));
    // a direct assignment that is declined goes back to admin
    const left = job.offeredVendorIds.filter((id) => !job.declinedVendorIds.some((d) => String(d) === String(id)));
    if (!left.length) {
      job.status = 'READY_TO_ASSIGN';
      require('../services/paintingJobService').notifyAdmins('Painting job declined', `${job.jobNumber} was declined — assign it again.`, job._id);
    }
    await job.save();
    res.json({ success: true, message: 'Job declined.' });
  } catch (error) {
    console.error('[PaintingJob] vendorDecline error:', error);
    fail(res, 500, 'Could not decline the job');
  }
};

/** POST /api/vendor/painting-jobs/:id/painters  (multipart: aadhaarPhoto; name, phone, aadhaarNumber) */
exports.vendorAddPainter = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (!['SCHEDULED', 'IN_PROGRESS'].includes(job.status)) return fail(res, 409, 'Painters can be added while the job is running.');
    const name = String(req.body.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    const aadhaar = String(req.body.aadhaarNumber || '').replace(/\D/g, '');
    if (!name) return fail(res, 400, 'Enter the painter\'s name.');
    if (!/^[6-9]\d{9}$/.test(phone)) return fail(res, 400, 'Enter a valid 10-digit mobile number.');
    if (!/^\d{12}$/.test(aadhaar)) return fail(res, 400, 'Enter the 12-digit Aadhaar number.');
    const photo = photoUrl(req.file);
    if (!photo) return fail(res, 400, 'Add a photo of the Aadhaar card.');
    if (job.painters.some((p) => String(p.aadhaarNumber) === aadhaar)) return fail(res, 409, 'This painter is already added.');
    job.painters.push({ name, phone, aadhaarNumber: aadhaar, aadhaarPhoto: photo });
    log(job, 'VENDOR', '', `Painter added: ${name}`);
    await job.save();
    res.json({ success: true, message: `${name} added.`, data: shape(job, 'vendor') });
  } catch (error) {
    console.error('[PaintingJob] vendorAddPainter error:', error);
    fail(res, 500, 'Could not add the painter');
  }
};

/** DELETE /api/vendor/painting-jobs/:id/painters/:painterId */
exports.vendorRemovePainter = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (!['SCHEDULED', 'IN_PROGRESS'].includes(job.status)) return fail(res, 409, 'Painters cannot be changed now.');
    const p = job.painters.id(req.params.painterId);
    if (!p) return fail(res, 404, 'Painter not found');
    log(job, 'VENDOR', '', `Painter removed: ${p.name}`);
    p.deleteOne();
    await job.save();
    res.json({ success: true, message: 'Painter removed.', data: shape(job, 'vendor') });
  } catch (error) {
    console.error('[PaintingJob] vendorRemovePainter error:', error);
    fail(res, 500, 'Could not remove the painter');
  }
};

/**
 * POST /api/vendor/painting-jobs/:id/visits/:visitId/report
 * multipart: photos[]; tasks (JSON array), areas (JSON [{room, wall}]), progressPercent, paintersPresent, note
 */
exports.vendorReport = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (!['SCHEDULED', 'IN_PROGRESS'].includes(job.status)) return fail(res, 409, 'Work can be reported while the job is running.');
    const visit = job.visits.id(req.params.visitId);
    if (!visit) return fail(res, 404, 'Visit not found');
    if (visit.dayKey > todayKey()) return fail(res, 409, 'You can report the work on the day of the visit.');
    if (!job.painters.length) return fail(res, 409, 'Add the painters working on this job first.');

    const tasks = parseJson(req.body.tasks, []).map((t) => String(t).trim().slice(0, 80)).filter(Boolean).slice(0, 30);
    const areas = parseJson(req.body.areas, []).map((a) => ({ room: String(a?.room || '').slice(0, 80), wall: String(a?.wall || '').slice(0, 80) })).filter((a) => a.room).slice(0, 200);
    const progressPercent = Math.max(0, Math.min(100, parseInt(req.body.progressPercent, 10) || 0));
    const paintersPresent = Math.max(0, Math.min(100, parseInt(req.body.paintersPresent, 10) || 0));
    const note = String(req.body.note || '').trim().slice(0, 1000);
    const photos = (req.files || []).map(photoUrl).filter(Boolean);

    if (!tasks.length) return fail(res, 400, 'Tick the work done today.');
    const quote = await PaintingQuotation.findById(job.quotationId).select('rooms addOns').lean();
    const allowed = new Set(workTasksOf(quote));
    const outside = tasks.filter((t) => !allowed.has(t));
    if (outside.length) return fail(res, 400, `Not part of this quotation: ${outside.join(', ')}.`);
    const okAreas = new Set(workAreasOf(quote).flatMap((r) => (r.walls.length ? r.walls.map((w) => `${r.room}|${w}`) : [`${r.room}|`])));
    const badArea = areas.find((a) => !okAreas.has(`${a.room}|${a.wall || ''}`));
    if (badArea) return fail(res, 400, `${badArea.room}${badArea.wall ? ` – ${badArea.wall}` : ''} is not part of this quotation.`);
    if (!areas.length) return fail(res, 400, 'Tick the rooms / walls worked on today.');
    const keep = visit.status === 'done' ? (visit.report?.photos || []) : [];
    if (!photos.length && !keep.length) return fail(res, 400, 'Add at least one photo of today\'s work.');

    // where was the phone? Once a day's report is proven (or accepted by admin), editing it later keeps that.
    const rules = siteCheck.rulesOf(await require('../models/PaintingRateCard').getCard());
    const saved = visit.toObject().report?.geo;
    const before = saved?.status ? saved : null;
    let geo = before;
    if (rules.enabled && !(before && (before.status === 'ok' || before.clearedAt))) {
      const point = siteCheck.readPoint(req.body.geoLat, req.body.geoLng, req.body.geoAccuracy);
      const survey = await require('../models/PaintingConsultation').findById(job.consultationId).select('siteLocation').lean();
      geo = { ...(point || {}), ...siteCheck.judge({ site: survey?.siteLocation, point, radiusM: rules.radiusM }) };
    }
    const newlyFlagged = siteCheck.isFlagged(geo) && !siteCheck.isFlagged(before);

    visit.status = 'done';
    visit.report = { tasks, areas, progressPercent, paintersPresent, note, photos: [...keep, ...photos].slice(0, 20), submittedAt: new Date(), ...(geo ? { geo } : {}) };
    if (job.status === 'SCHEDULED') job.status = 'IN_PROGRESS';
    log(job, 'VENDOR', '', `Work reported for ${visit.dayKey}`, `${progressPercent}% done`);
    const where = geo?.status === 'far' ? `about ${geo.distanceM} m away from the site` : 'without a location';
    if (newlyFlagged) log(job, 'SYSTEM', '', `Location check: the report of ${visit.dayKey} was sent ${where}`);
    await job.save();
    if (newlyFlagged) {
      await require('../services/paintingJobService').notifyAdmins('Check a painting work report', `${job.jobNumber}: the report of ${visit.dayKey} was sent ${where}. The vendor advance is on hold until you accept it.`, job._id);
    }
    await releaseVendorAdvance(job._id); // first day's report: the vendor advance, if admin set one
    notify({ userId: job.userId, title: 'Today\'s painting update', message: `${tasks.slice(0, 3).join(', ')} — ${progressPercent}% of the work is done.`, relatedId: job._id, data: { jobId: job._id } });
    const flagged = rules.enabled && siteCheck.isFlagged(geo);
    res.json({
      success: true,
      message: flagged ? 'Work saved, but your location did not match the site. Admin will check it.' : 'Today\'s work saved.',
      locationFlag: flagged,
      data: shape(job, 'vendor')
    });
  } catch (error) {
    console.error('[PaintingJob] vendorReport error:', error);
    fail(res, 500, 'Could not save the work report');
  }
};

/** POST /api/vendor/painting-jobs/:id/complete/request — the customer gets a code */
exports.vendorRequestCompletion = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (!['IN_PROGRESS', 'COMPLETION_PENDING'].includes(job.status)) return fail(res, 409, 'Report the work first; the job can be completed after that.');
    // the work is complete only when every visit day has been done and reported (the vendor is paid after that)
    const pendingVisits = (job.visits || []).filter((v) => v.status !== 'done');
    if (pendingVisits.length) {
      return fail(res, 409, `${pendingVisits.length} visit day${pendingVisits.length === 1 ? '' : 's'} still to be done (${pendingVisits.map((v) => v.dayKey).join(', ')}). Report each day's work first; the job can be completed after the last visit.`);
    }
    job.completion.otp = String(crypto.randomInt(1000, 10000));
    job.completion.otpExpiresAt = new Date(Date.now() + 48 * 3600 * 1000);
    job.completion.requestedAt = new Date();
    job.status = 'COMPLETION_PENDING';
    log(job, 'VENDOR', '', 'Vendor marked the work complete — waiting for the customer\'s code');
    await job.save();
    notify({ userId: job.userId, title: 'Is your painting complete?', message: `Check the work. If you are happy, give the painter the code ${job.completion.otp}.`, relatedId: job._id, data: { jobId: job._id } });
    res.json({ success: true, message: 'Ask the customer for the 4-digit code shown in their app.' });
  } catch (error) {
    console.error('[PaintingJob] vendorRequestCompletion error:', error);
    fail(res, 500, 'Could not request completion');
  }
};

/** POST /api/vendor/painting-jobs/:id/complete/verify  { otp } */
exports.vendorVerifyCompletion = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (job.status !== 'COMPLETION_PENDING') return fail(res, 409, 'Mark the work complete first.');
    if (!job.completion.otp || job.completion.otpExpiresAt < new Date()) return fail(res, 400, 'The code expired. Send it again.');
    if (String(req.body.otp || '').trim() !== job.completion.otp) return fail(res, 400, 'Wrong code.');
    job.completion.otp = null;
    job.completion.completedAt = new Date();
    job.status = 'COMPLETED';
    job.balance.status = job.balance.amount > 0 ? 'pending' : 'paid';
    log(job, 'VENDOR', '', 'Customer confirmed the work is complete');
    await job.save();
    notify({ userId: job.userId, title: 'Painting completed', message: job.balance.amount > 0 ? `Pay the balance ₹${job.balance.amount} in the app.` : 'Thank you! Your painting work is complete.', relatedId: job._id, data: { jobId: job._id } });
    require('../services/paintingJobService').notifyAdmins('Painting job completed', `${job.jobNumber} is complete. Balance ₹${job.balance.amount}.`, job._id);
    await settleJobPayout(job); // nothing owed by the customer -> the vendor is paid now
    res.json({ success: true, message: 'Work completed.', data: shape(job, 'vendor') });
  } catch (error) {
    console.error('[PaintingJob] vendorVerifyCompletion error:', error);
    fail(res, 500, 'Could not complete the job');
  }
};

/** POST /api/vendor/painting-jobs/:id/balance/cash — the vendor collected the balance in cash */
exports.vendorCollectCash = async (req, res) => {
  try {
    const job = await vendorLoad(req);
    if (!job || !isMine(job, req)) return fail(res, 404, 'Job not found');
    if (job.status !== 'COMPLETED' || job.balance.status !== 'pending') return fail(res, 409, 'There is no balance to collect.');
    job.balance.status = 'paid';
    job.balance.method = 'cash';
    job.balance.receivedBy = 'vendor';
    job.balance.paidAt = new Date();
    job.balance.markedBy = 'Vendor';
    log(job, 'VENDOR', '', `Balance ₹${job.balance.amount} collected in cash`);
    await job.save();
    await settleJobPayout(job);
    res.json({ success: true, message: 'Cash collection recorded.', data: shape(job, 'vendor') });
  } catch (error) {
    console.error('[PaintingJob] vendorCollectCash error:', error);
    fail(res, 500, 'Could not record the cash');
  }
};

// ══════════════════════════════ CUSTOMER ══════════════════════════════

const userLoad = (req) => (OID(req.params.id) ? PaintingJob.findOne({ _id: req.params.id, userId: req.user.id }) : null);

/** GET /api/users/painting-jobs */
exports.userList = async (req, res) => {
  try {
    let jobs = await PaintingJob.find({ userId: req.user.id }).sort({ createdAt: -1 })
      .populate('vendorId', 'name businessName phone').lean();

    // A painting job whose booking was cancelled (by admin, the customer, a vendor ... any path) is cancelled too:
    // it must not keep asking the customer for an advance. Cancels it here if no other path did.
    try {
      const open = jobs.filter((j) => !['COMPLETED', 'CANCELLED'].includes(j.status));
      if (open.length) {
        const PaintingConsultation = require('../models/PaintingConsultation');
        const Booking = require('../models/Booking');
        const cons = await PaintingConsultation.find({ _id: { $in: open.map((j) => j.consultationId) } }).select('_id bookingId').lean();
        const bookings = await Booking.find({ _id: { $in: cons.map((c) => c.bookingId).filter(Boolean) }, status: { $in: ['cancelled', 'no_vendors'] } }).select('_id').lean();
        const dead = new Set(bookings.map((b) => String(b._id)));
        const deadCons = cons.filter((c) => c.bookingId && dead.has(String(c.bookingId))).map((c) => String(c.consultationId || c._id));
        const staleIds = open.filter((j) => deadCons.includes(String(j.consultationId))).map((j) => j._id);
        if (staleIds.length) {
          await PaintingJob.updateMany({ _id: { $in: staleIds } }, { $set: { status: 'CANCELLED' }, $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Cancelled because the booking was cancelled', note: '' } } });
          await PaintingConsultation.updateMany({ _id: { $in: deadCons } }, { $set: { status: 'QUOTE_DECLINED' } });
          await Promise.all(staleIds.map((id) => recoverVendorAdvance(id)));
          jobs = jobs.map((j) => (staleIds.some((id) => String(id) === String(j._id)) ? { ...j, status: 'CANCELLED' } : j));
        }
      }
    } catch (healErr) {
      console.error('[PaintingJob] could not sync cancelled bookings:', healErr.message);
    }
    res.json({ success: true, data: jobs.map((j) => shape(j, 'user')), today: todayKey() });
  } catch (error) {
    console.error('[PaintingJob] userList error:', error);
    fail(res, 500, 'Failed to load your painting work');
  }
};

/** POST /api/users/painting-jobs/:id/pay/:kind — Razorpay order for the advance or the balance */
exports.userCreateOrder = async (req, res) => {
  try {
    const kind = req.params.kind === 'balance' ? 'balance' : 'advance';
    const job = await userLoad(req);
    if (!job) return fail(res, 404, 'Job not found');
    // the advance stays payable even if admin assigned the work before it was paid
    const due = kind === 'advance'
      ? (job.advance?.amount > 0 && job.advance.status !== 'paid' && !['COMPLETED', 'CANCELLED'].includes(job.status))
      : (job.status === 'COMPLETED' && job.balance.status === 'pending');
    if (!due || !(job[kind].amount > 0)) return fail(res, 409, 'Nothing to pay right now.');
    const order = await createOrder(job[kind].amount, 'INR', `${job.jobNumber}-${kind === 'advance' ? 'ADV' : 'BAL'}`.slice(0, 40), { paintingJobId: String(job._id), type: `painting_${kind}`, userId: String(job.userId) });
    if (!order.success) return fail(res, 500, order.error || 'Could not start the payment.');
    job[kind].razorpayOrderId = order.orderId;
    job[kind].status = 'pending';
    await job.save();
    res.json({ success: true, data: { orderId: order.orderId, amount: job[kind].amount, currency: 'INR', key: process.env.RAZORPAY_KEY_ID } });
  } catch (error) {
    console.error('[PaintingJob] userCreateOrder error:', error);
    fail(res, 500, 'Could not start the payment');
  }
};

/** POST /api/users/painting-jobs/:id/pay/:kind/verify  { razorpay_order_id, razorpay_payment_id, razorpay_signature } */
exports.userVerifyPayment = async (req, res) => {
  try {
    const kind = req.params.kind === 'balance' ? 'balance' : 'advance';
    const job = await userLoad(req);
    if (!job) return fail(res, 404, 'Job not found');
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || job[kind].razorpayOrderId !== razorpay_order_id) return fail(res, 400, 'This payment does not belong to this job.');
    if (job[kind].status === 'paid') return res.json({ success: true, message: 'Already paid.', data: shape(job, 'user') });
    if (!verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature)) return fail(res, 400, 'Payment could not be verified.');

    job[kind].status = 'paid';
    job[kind].method = 'online';
    job[kind].razorpayPaymentId = razorpay_payment_id;
    job[kind].paidAt = new Date();
    if (kind === 'advance' && job.status === 'ADVANCE_PENDING') job.status = 'READY_TO_ASSIGN';
    log(job, 'USER', job.customerName, `${kind === 'advance' ? 'Advance' : 'Balance'} ₹${job[kind].amount} paid online`);
    await job.save();

    try {
      const Transaction = require('../models/Transaction');
      await Transaction.findOneAndUpdate(
        { referenceId: razorpay_payment_id, referenceType: `painting_${kind}` },
        {
          userId: job.userId, vendorId: job.vendorId || null, zoneId: job.zoneId || null, amount: job[kind].amount,
          type: 'payment', paymentMethod: 'razorpay', status: 'completed',
          description: `Painting ${kind} for ${job.jobNumber}`, referenceId: razorpay_payment_id, referenceType: `painting_${kind}`,
          metadata: { razorpayOrderId: razorpay_order_id, paintingJobId: String(job._id) }
        },
        { upsert: true, setDefaultsOnInsert: true }
      );
    } catch (txErr) {
      console.error('[PaintingJob] transaction ledger write failed:', txErr.message);
    }
    if (kind === 'advance') {
      await releaseMaterialAtAdvance(job._id); // if a vendor already has the job
      await releaseVendorAdvance(job._id); // if work was already reported
    }
    await settleJobPayout(job);
    if (kind === 'advance') require('../services/paintingJobService').notifyAdmins('Painting advance paid', `${job.customerName || 'Customer'} paid ₹${job.advance.amount} for ${job.jobNumber}. Assign the job.`, job._id);
    res.json({ success: true, message: 'Payment successful.', data: shape(job, 'user') });
  } catch (error) {
    console.error('[PaintingJob] userVerifyPayment error:', error);
    fail(res, 500, 'Could not verify the payment');
  }
};
