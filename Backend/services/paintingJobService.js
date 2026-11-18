const PaintingJob = require('../models/PaintingJob');

/**
 * Shared bits of the painting-work flow (see models/PaintingJob.js): opening a job when the customer
 * accepts a quotation, the timeline, notifications and the IST day helpers.
 */

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKeyOf = (d) => IST_DAY.format(new Date(d));
const todayKey = () => dayKeyOf(new Date());
const dateOfKey = (key) => new Date(`${key}T00:00:00+05:30`);

/** A YYYY-MM-DD (or a date) -> its IST day key, or '' when it is not a date. */
const toDayKey = (v) => {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return String(v);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : dayKeyOf(d);
};

const log = (job, byType, byName, action, note = '') => {
  job.timeline.push({ at: new Date(), byType, byName: byName || '', action, note });
};

/** Never throws: a failed notification must not undo the action it belongs to. */
const notify = async (payload) => {
  try {
    const { createNotification } = require('../controllers/notificationControllers/notificationController');
    await createNotification({ type: 'general', relatedType: 'booking', ...payload, data: { isPaintingJob: true, ...(payload.data || {}) } });
  } catch (e) {
    console.error('[PaintingJob] notification failed:', e.message);
  }
};

const notifyAdmins = async (title, message, jobId) => {
  try {
    const Admin = require('../models/Admin');
    const admins = await Admin.find({ role: { $in: ['SUPER_ADMIN', 'CITY_ADMIN', 'super_admin', 'city_admin', 'admin'] } }).select('_id').lean();
    await Promise.all(admins.map((a) => notify({ adminId: a._id, title, message, relatedId: jobId, data: { jobId } })));
  } catch (e) {
    console.error('[PaintingJob] admin notification failed:', e.message);
  }
};

/** Live refresh for vendor apps (best effort). */
const emitToVendors = (vendorIds, event, payload) => {
  try {
    const { getIO } = require('../sockets');
    const io = getIO();
    if (!io || !vendorIds?.length) return;
    vendorIds.reduce((t, id) => t.to(`vendor_${id}`), io).emit(event, payload);
  } catch (e) {
    console.error('[PaintingJob] socket emit failed:', e.message);
  }
};

/**
 * The customer accepted the quotation: open the job (once per consultation). Called from the
 * customer's accept, after the consultation and quotation are saved.
 */
const openJobForAcceptedQuote = async ({ consultation, quotation, expectedStartDate, note, userName, userPhone }) => {
  const existing = await PaintingJob.findOne({ consultationId: consultation._id });
  const total = Number(quotation?.summary?.grandTotal || quotation?.calculation?.grandTotal || 0);
  if (existing) {
    // the customer accepted again after a revision: refresh what they agreed to, keep the job
    if (['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'CANCELLED'].includes(existing.status)) {
      existing.quotationId = quotation._id;
      existing.totalAmount = total;
      existing.expectedStartDate = expectedStartDate || existing.expectedStartDate;
      existing.customerNote = note ?? existing.customerNote;
      log(existing, 'USER', userName, 'Customer accepted the revised quotation');
      if (existing.advance?.status === 'paid') {
        // advance already in: only the balance moves with the new total
        existing.balance = { amount: Math.max(0, Math.round((total - existing.advance.amount) * 100) / 100), status: 'none' };
        existing.status = 'READY_TO_ASSIGN';
      } else {
        existing.status = 'AWAITING_APPROVAL';
        existing.advance = { amount: 0, status: 'none' };
        existing.balance = { amount: total, status: 'none' };
        await applyDefaultAdvance(existing);
      }
      await existing.save();
    }
    return existing;
  }
  const job = new PaintingJob({
    consultationId: consultation._id,
    quotationId: quotation._id,
    userId: consultation.userId?._id || consultation.userId,
    zoneId: consultation.zoneId || null,
    surveyVendorId: consultation.vendorId?._id || consultation.vendorId || null,
    propertyType: consultation.propertyType || '',
    address: consultation.address || {},
    customerName: userName || '',
    customerPhone: userPhone || consultation.userPhone || '',
    totalAmount: total,
    expectedStartDate: expectedStartDate || null,
    customerNote: note || '',
    status: 'AWAITING_APPROVAL',
    balance: { amount: total, status: 'none' }
  });
  log(job, 'USER', userName, 'Customer accepted the quotation', expectedStartDate ? `Wants work to start on ${dayKeyOf(expectedStartDate)}` : '');
  await applyDefaultAdvance(job);
  await job.save();
  notifyAdmins('Painting quotation accepted', `${userName || 'A customer'} accepted a painting quotation of ₹${total}. Review it and set the advance.`, job._id);
  return job;
};

/**
 * The admin's default advance (rate card advancePercent): set on the job as soon as it opens, so the
 * customer sees "Pay advance" right after confirming. 0 % = admin sets the advance per job.
 */
const applyDefaultAdvance = async (job) => {
  try {
    const PaintingRateCard = require('../models/PaintingRateCard');
    const card = await PaintingRateCard.getCard();
    const pct = Number(card.advancePercent) || 0;
    if (pct <= 0 || !(job.totalAmount > 0)) return;
    const amount = Math.round((job.totalAmount * pct) / 100);
    job.advance = { amount, status: 'pending', method: '', razorpayOrderId: null, razorpayPaymentId: null, paidAt: null };
    job.balance = { amount: Math.round((job.totalAmount - amount) * 100) / 100, status: 'none' };
    job.status = 'ADVANCE_PENDING';
    log(job, 'SYSTEM', '', `Advance ${pct}% = ₹${amount} (default)`);
  } catch (e) {
    console.error('[PaintingJob] default advance failed:', e.message);
  }
};

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Who gets what on a painting job (Admin > Settings > Painting Settings, painting only):
 *   job total (GST-inclusive)
 *     vendor share  = vendorProfitPercent % of the total
 *        - vendor SGST + CGST   (by the vendor's registration type, Settings.vendorTaxRatesByType)
 *        = vendor net payout
 *     platform share = the rest of the total
 *        - GST on it, taken out the inclusive way (net = x * 100 / (100 + GST))
 *        = platform net profit
 * plus the GST already inside the customer's bill, and who actually holds the money received
 * (online = platform, cash = the vendor) so the net cash movement between them is clear.
 * Computed from the job as it stands, so it is also a preview before the work is complete.
 */
const settlementOf = async (job, { quotation, vendor } = {}) => {
  const PaintingRateCard = require('../models/PaintingRateCard');
  const Settings = require('../models/Settings');
  const { applyVendorDeductions, splitMarginGst, getVendorTaxPercents } = require('./commissionService');
  const [card, settings] = await Promise.all([PaintingRateCard.getCard(), Settings.findOne({ type: 'global' }).lean()]);

  const total = r2(job.totalAmount);
  const billGst = r2(quotation?.summary?.gst ?? quotation?.gst?.totalGst ?? 0);
  const gstPct = Number(quotation?.gst?.gstPercentage ?? card.gstPercentage ?? 18) || 0;
  const vendorPct = card.vendorProfitPercent !== null && card.vendorProfitPercent !== undefined
    ? Number(card.vendorProfitPercent)
    : 100 - (settings?.commissionPercentage !== undefined ? Number(settings.commissionPercentage) : 20);

  const vendorShare = r2((total * vendorPct) / 100);
  const platformShare = r2(total - vendorShare);
  const { gst: platformGst, net: platformNet } = splitMarginGst(platformShare, gstPct, true);
  const { sgstPct, cgstPct, totalPct } = getVendorTaxPercents(vendor?.vendorType, settings);
  const d = applyVendorDeductions(vendorShare, { sgstPct, cgstPct, platformCommPct: 0, levelCommPct: 0 });

  const received = (p) => (p?.status === 'paid' ? r2(p.amount) : 0);
  const adv = received(job.advance);
  const bal = received(job.balance);
  const heldBy = { platform: 0, vendor: 0 };
  [[adv, job.advance], [bal, job.balance]].forEach(([amt, p]) => {
    if (amt > 0) heldBy[p.method === 'online' ? 'platform' : 'vendor'] += amt;
  });
  const vendorNet = d.net;
  // positive = the vendor holds more cash than their own payout, so they owe the platform;
  // negative = the platform holds money that belongs to the vendor and has to pay it out.
  const vendorOwesPlatform = r2(heldBy.vendor - vendorNet);

  return {
    total,
    billGst: { amount: billGst, percentage: gstPct, note: 'GST included in the customer bill' },
    customerPaid: { advance: adv, balance: bal, total: r2(adv + bal), pending: r2(Math.max(0, total - adv - bal)) },
    heldBy: { platform: r2(heldBy.platform), vendor: r2(heldBy.vendor) },
    platform: { percent: r2(100 - vendorPct), share: platformShare, gst: platformGst, netProfit: platformNet },
    vendor: {
      percent: vendorPct,
      share: vendorShare,
      sgstPercent: sgstPct, cgstPercent: cgstPct, taxPercent: totalPct,
      sgst: d.sgst, cgst: d.cgst, taxableShare: d.taxableBase,
      netPayout: vendorNet
    },
    vendorOwesPlatform,
    complete: job.status === 'COMPLETED'
  };
};

/** Mask an Aadhaar number for display: XXXX XXXX 1234. */
const maskAadhaar = (n) => {
  const d = String(n || '').replace(/\D/g, '');
  return d.length >= 4 ? `XXXX XXXX ${d.slice(-4)}` : '';
};

module.exports = { settlementOf, applyDefaultAdvance, PaintingJob, dayKeyOf, todayKey, dateOfKey, toDayKey, log, notify, notifyAdmins, emitToVendors, openJobForAcceptedQuote, maskAadhaar };
