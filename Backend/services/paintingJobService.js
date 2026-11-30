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
  const labourAmount = Math.round((Number(quotation?.labourSummary?.total) || 0) * 100) / 100;
  if (existing) {
    // the customer accepted again after a revision: refresh what they agreed to, keep the job
    if (['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'CANCELLED'].includes(existing.status)) {
      existing.quotationId = quotation._id;
      existing.totalAmount = total;
      existing.labourAmount = labourAmount;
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
    labourAmount,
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
 * Who gets what on a painting job:
 *   job total (GST-inclusive)
 *     vendor share  = the LABOUR priced on the quotation (putty + primer + paint + exterior paint;
 *                     area x coats x the rate the admin set on the brand / exterior paint)
 *        - vendor SGST + CGST   (by the vendor's registration type, Settings.vendorTaxRatesByType)
 *        = vendor net payout
 *     platform share = the rest of the total (the paint and other material)
 *        - GST on it, taken out the inclusive way (net = x * 100 / (100 + GST))
 *        = platform net profit
 * plus the GST already inside the customer's bill, and who actually holds the money received
 * (online = platform, cash = the vendor) so the net cash movement between them is clear.
 * Computed from the job as it stands, so it is also a preview before the work is complete.
 *
 * `vendor.percent` is only what that labour works out to as a share of the bill (for display).
 * A quote made before labour existed has no labour figure, so its vendor share is 0 and admin can
 * see it on the job: nothing is silently guessed from a commission %.
 */
const settlementOf = async (job, { quotation, vendor, fresh = false } = {}) => {
  const PaintingRateCard = require('../models/PaintingRateCard');
  const Settings = require('../models/Settings');
  const { applyVendorDeductions, splitMarginGst, getVendorTaxPercents } = require('./commissionService');
  const [card, settings] = await Promise.all([PaintingRateCard.getCard(), Settings.findOne({ type: 'global' }).lean()]);

  const total = r2(job.totalAmount);
  const billGst = r2(quotation?.summary?.gst ?? quotation?.gst?.totalGst ?? 0);
  const gstPct = Number(quotation?.gst?.gstPercentage ?? card.gstPercentage ?? 18) || 0;

  // the labour on the quotation is the vendor's share (never more than the bill itself)
  const labour = r2(Number(quotation?.labourSummary?.total ?? job.labourAmount ?? 0) || 0);
  const vendorShare = r2(Math.max(0, Math.min(total, labour)));
  const vendorPct = total > 0 ? r2((vendorShare * 100) / total) : 0;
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
  // TDS: withheld from the vendor's earning (after SGST / CGST), exactly like on a booking
  const tdsPct = Math.max(0, Number(settings?.tdsPercentage ?? 1) || 0);
  const vendorTds = r2((d.net * tdsPct) / 100);
  const vendorNet = r2(d.net - vendorTds);
  const locked = !fresh && job.payout?.settled ? job.payout : null; // a settled job keeps the figures it was settled with
  // positive = the vendor holds more cash than their own payout, so they owe the platform;
  // negative = the platform holds money that belongs to the vendor and has to pay it out.
  const vendorOwesPlatform = r2(heldBy.vendor - vendorNet);

  const result = {
    total,
    billGst: { amount: billGst, percentage: gstPct, note: 'GST included in the customer bill' },
    customerPaid: { advance: adv, balance: bal, total: r2(adv + bal), pending: r2(Math.max(0, total - adv - bal)) },
    heldBy: { platform: r2(heldBy.platform), vendor: r2(heldBy.vendor) },
    platform: { percent: r2(100 - vendorPct), share: platformShare, gst: platformGst, netProfit: platformNet },
    vendor: {
      percent: vendorPct,
      labour, // the labour priced on the quotation — this is what the share is
      share: vendorShare,
      sgstPercent: sgstPct, cgstPercent: cgstPct, taxPercent: totalPct,
      sgst: d.sgst, cgst: d.cgst, taxableShare: d.taxableBase,
      tdsPercent: tdsPct, tds: vendorTds, netBeforeTds: d.net,
      netPayout: vendorNet
    },
    vendorOwesPlatform,
    complete: job.status === 'COMPLETED'
  };
  if (locked) {
    result.total = r2(locked.total);
    result.platform = { percent: r2(100 - locked.vendorPercent), share: r2(locked.platformShare), gst: r2(locked.platformGst), netProfit: r2(locked.platformNet) };
    result.vendor = { ...result.vendor, percent: locked.vendorPercent, share: r2(locked.vendorShare), sgst: r2(locked.vendorSgst), cgst: r2(locked.vendorCgst), tds: r2(locked.vendorTds || 0), netBeforeTds: r2(locked.vendorNetBeforeTds || locked.vendorNet), netPayout: r2(locked.vendorNet) };
    result.vendorOwesPlatform = r2(locked.adminDue - locked.creditedToWallet);
    result.settled = { at: locked.settledAt, creditedToWallet: r2(locked.creditedToWallet), cashKept: r2(locked.cashKept), adminDue: r2(locked.adminDue) };
  }
  return result;
};

/**
 * Pays the vendor for a painting job — once the work is COMPLETE and everything the customer owes is PAID.
 *
 *   vendor net payout N   (job total x the vendor % in Admin > Settings > Painting Settings, minus the vendor's SGST / CGST)
 *   money the vendor holds in cash C   (cash / offline payments)      money the platform holds P   (online payments)
 *
 *   C < N  -> the platform owes the vendor N - C: it is credited to the vendor's WALLET (credits + earnings)
 *   C > N  -> the vendor holds more than their earning: the surplus C - N is owed to admin (wallet DUES)
 *   the part of N the vendor already holds in cash stays in hand (shown in the ledger, not added to the wallet)
 *
 * Runs once per job (atomic claim on payout.settled) and writes a Transaction line for each movement, so admin has a
 * full record. Never throws: a failure is logged and the job is left unsettled so it can be retried by the next call.
 */
const settleJobPayout = async (jobOrId) => {
  try {
    const PaintingJob = require('../models/PaintingJob');
    const Vendor = require('../models/Vendor');
    const PaintingQuotation = require('../models/PaintingQuotation');
    const Transaction = require('../models/Transaction');
    const { rupeesToCredits } = require('../utils/walletCreditHelper');
    const { enforceVendorCashLimit } = require('./commissionService');

    const id = jobOrId?._id || jobOrId;
    const job = await PaintingJob.findById(id);
    if (!job || job.status !== 'COMPLETED' || !job.vendorId || job.payout?.settled) return null;
    // the vendor is paid only after ALL the visit days are done
    if ((job.visits || []).some((v) => v.status !== 'done')) return null;
    const advanceOk = !(job.advance?.amount > 0) || job.advance.status === 'paid';
    const balanceOk = !(job.balance?.amount > 0) || job.balance.status === 'paid';
    if (!advanceOk || !balanceOk) return null; // still waiting for the customer's money

    // claim it: a second call (double tap, webhook + callback) finds it already taken
    const claimed = await PaintingJob.findOneAndUpdate({ _id: job._id, 'payout.settled': { $ne: true } }, { $set: { 'payout.settled': true, 'payout.settledAt': new Date() } }, { new: true });
    if (!claimed) return null;

    try {
      const [vendor, quotation] = await Promise.all([Vendor.findById(job.vendorId).select('vendorType zoneId name businessName').lean(), PaintingQuotation.findById(job.quotationId).lean()]);
      const s = await settlementOf(claimed, { quotation, vendor, fresh: true });
      const N = r2(s.vendor.netPayout);
      const C = r2(s.heldBy.vendor);
      const P = r2(s.heldBy.platform);
      const cashKept = r2(Math.min(C, N));
      const credit = r2(Math.max(0, N - C));
      const adminDue = r2(Math.max(0, C - N));

      const inc = {};
      if (credit > 0) { inc['wallet.credits'] = await rupeesToCredits(credit); inc['wallet.earnings'] = credit; }
      if (adminDue > 0) inc['wallet.dues'] = adminDue;
      if (C > 0) inc['wallet.totalCashCollected'] = C;
      let updatedVendor = null;
      if (Object.keys(inc).length) updatedVendor = await Vendor.findByIdAndUpdate(job.vendorId, { $inc: inc }, { new: true });

      const base = { userId: job.userId, vendorId: job.vendorId, zoneId: job.zoneId || vendor?.zoneId || null, metadata: { paintingJobId: String(job._id), type: 'painting_payout', jobNumber: job.jobNumber } };
      const lines = [];
      if (credit > 0) lines.push({ ...base, type: 'earnings_credit', amount: credit, status: 'completed', paymentMethod: 'system', description: `Painting payout ₹${credit} for ${job.jobNumber} credited to your wallet (customer paid ₹${P} online to the platform; your earning ₹${N}${C > 0 ? `, ₹${C} already collected in cash` : ''})`, metadata: { ...base.metadata, addedToWallet: true } });
      if (cashKept > 0) lines.push({ ...base, type: 'earnings_credit', amount: cashKept, status: 'completed', paymentMethod: 'system', description: `Cash earnings ₹${cashKept} for painting job ${job.jobNumber} (collected in cash, not added to wallet)`, metadata: { ...base.metadata, addedToWallet: false, isCash: true } });
      if (adminDue > 0) lines.push({ ...base, type: 'cash_collection', amount: adminDue, status: 'completed', paymentMethod: 'cash', description: `COD Admin Due of ₹${adminDue} recorded for painting job ${job.jobNumber} (Cash collected: ₹${C}, Vendor earning: ₹${N})` });
      if ((s.vendor.tds || 0) > 0) lines.push({ ...base, type: 'tds_deduction', amount: s.vendor.tds, status: 'completed', paymentMethod: 'system', description: `TDS ${s.vendor.tdsPercent}% on vendor earning ₹${s.vendor.netBeforeTds} for painting job ${job.jobNumber}`, metadata: { ...base.metadata, type: 'painting_tds', tdsRate: s.vendor.tdsPercent, tdsBase: s.vendor.netBeforeTds } });
      if (lines.length) await Transaction.insertMany(lines);

      await PaintingJob.updateOne({ _id: job._id }, { $set: {
        'payout.vendorId': job.vendorId, 'payout.total': s.total, 'payout.vendorPercent': s.vendor.percent, 'payout.vendorShare': s.vendor.share,
        'payout.vendorSgst': s.vendor.sgst, 'payout.vendorCgst': s.vendor.cgst, 'payout.vendorNet': N, 'payout.vendorTds': s.vendor.tds || 0, 'payout.vendorNetBeforeTds': s.vendor.netBeforeTds || N,
        'payout.platformShare': s.platform.share, 'payout.platformGst': s.platform.gst, 'payout.platformNet': s.platform.netProfit,
        'payout.heldByVendor': C, 'payout.heldByPlatform': P, 'payout.creditedToWallet': credit, 'payout.cashKept': cashKept, 'payout.adminDue': adminDue
      }, $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Vendor payout settled', note: `Earning ₹${N} (${s.vendor.percent}% of ₹${s.total} − tax). ${credit > 0 ? `₹${credit} credited to the vendor wallet. ` : ''}${cashKept > 0 ? `₹${cashKept} kept in cash. ` : ''}${adminDue > 0 ? `₹${adminDue} due to admin.` : ''}`.trim() } } });

      if (adminDue > 0 && updatedVendor) await enforceVendorCashLimit(updatedVendor);
      notify({ vendorId: job.vendorId, title: 'Painting payout', message: credit > 0 ? `₹${credit} for ${job.jobNumber} was added to your wallet.` : adminDue > 0 ? `${job.jobNumber} is settled. ₹${adminDue} is due to admin from the cash you collected.` : `${job.jobNumber} is settled. Your earning ₹${N} was collected in cash.`, relatedId: job._id, data: { jobId: job._id } });
      return { N, C, P, credit, cashKept, adminDue };
    } catch (inner) {
      // undo the claim so the next call can try again; nothing was applied twice because the claim came first
      console.error('[PaintingJob] payout failed, will retry:', inner);
      await PaintingJob.updateOne({ _id: job._id }, { $set: { 'payout.settled': false, 'payout.settledAt': null } });
      return null;
    }
  } catch (e) {
    console.error('[PaintingJob] settleJobPayout error:', e);
    return null;
  }
};

/** Mask an Aadhaar number for display: XXXX XXXX 1234. */
const maskAadhaar = (n) => {
  const d = String(n || '').replace(/\D/g, '');
  return d.length >= 4 ? `XXXX XXXX ${d.slice(-4)}` : '';
};

module.exports = { settlementOf, settleJobPayout, applyDefaultAdvance, PaintingJob, dayKeyOf, todayKey, dateOfKey, toDayKey, log, notify, notifyAdmins, emitToVendors, openJobForAcceptedQuote, maskAadhaar };
