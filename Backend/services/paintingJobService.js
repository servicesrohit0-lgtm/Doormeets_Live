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
  const materialAmount = require('../utils/paintingPayoutSplit').materialAmountOf(quotation);
  if (existing) {
    // the customer accepted again after a revision: refresh what they agreed to, keep the job
    if (['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'CANCELLED'].includes(existing.status)) {
      existing.quotationId = quotation._id;
      existing.totalAmount = total;
      existing.labourAmount = labourAmount;
      existing.materialAmount = materialAmount;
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
    materialAmount,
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

/** Is this payment's money with the platform? Paid in the app, or received by admin outside it. */
const withPlatform = (payment) => payment?.method === 'online' || payment?.receivedBy === 'admin';

/**
 * Who gets what on a painting job: the split itself (the vendor's % of the labour, every tax and
 * deduction, and which admin page each rate comes from) is in utils/paintingPayoutSplit.js. Added here: the GST already inside the customer's bill, and who actually holds the money
 * received (online = platform, cash = the vendor) so the net cash movement between them is clear.
 * Computed from the job as it stands, so it is also a preview before the work is complete; a settled
 * job keeps the figures it was settled with.
 *
 * A quote made before labour existed has no labour figure, so its vendor share is 0 and admin can
 * see it on the job: nothing is silently guessed from a commission %.
 */
const settlementOf = async (job, { quotation, vendor, fresh = false } = {}) => {
  const PaintingRateCard = require('../models/PaintingRateCard');
  const Settings = require('../models/Settings');
  const { labourPercentOf, materialAmountOf, ratesFor, splitPaintingPayout, taxesOf } = require('../utils/paintingPayoutSplit');
  const [card, settings] = await Promise.all([PaintingRateCard.getCard(), Settings.findOne({ type: 'global' }).lean()]);

  const billGst = r2(quotation?.summary?.gst ?? quotation?.gst?.totalGst ?? 0);
  const gstPct = Number(quotation?.gst?.gstPercentage ?? card.gstPercentage ?? 18) || 0;
  const labour = r2(Number(quotation?.labourSummary?.total ?? job.labourAmount ?? 0) || 0);
  const rates = ratesFor({ labourPercent: labourPercentOf(card), settings, vendorType: vendor?.vendorType, level: vendor?.currentLevel });
  const material = r2(materialAmountOf(quotation) ?? job.materialAmount ?? 0);
  const locked = !fresh && job.payout?.settled ? job.payout : null;
  const split = locked ? lockedSplit(locked, gstPct) : splitPaintingPayout({ total: job.totalAmount, labour, material, rates });
  const { total, platform, vendor: vendorSide, vendorReceives } = split;

  const received = (p) => (p?.status === 'paid' ? r2(p.amount) : 0);
  const adv = received(job.advance);
  const bal = received(job.balance);
  const heldBy = { platform: 0, vendor: 0 };
  [[adv, job.advance], [bal, job.balance]].forEach(([amt, p]) => {
    if (amt > 0) heldBy[withPlatform(p) ? 'platform' : 'vendor'] += amt;
  });

  const materialGiven = locked ? r2(locked.materialEarly) : materialGivenTo(job);
  const advanceGiven = locked ? r2(locked.earningEarly) : vendorAdvanceGivenTo(job);

  const result = {
    total,
    billGst: { amount: billGst, percentage: gstPct, note: 'GST included in the customer bill' },
    customerPaid: { advance: adv, balance: bal, total: r2(adv + bal), pending: r2(Math.max(0, total - adv - bal)) },
    heldBy: { platform: r2(heldBy.platform), vendor: r2(heldBy.vendor) },
    material: split.material, // passed to the vendor to pay the shop
    vendorReceives, // earning + material
    materialGiven, // of that, already in the vendor's wallet since the advance
    advanceGiven, // of the earning, already in the vendor's wallet as the vendor advance
    advanceRecovered: Boolean(job.vendorAdvance?.recoveredAt),
    platform,
    vendor: { ...vendorSide, assumed: !locked && !vendor }, // assumed: no vendor yet, so the default type and level
    taxes: taxesOf({ platform, vendor: vendorSide }),
    // positive = the vendor holds more cash than their earning + material money, so they owe the platform;
    // negative = the platform holds money that belongs to the vendor and has to pay it out.
    vendorOwesPlatform: r2(heldBy.vendor - (vendorReceives - materialGiven - advanceGiven)),
    complete: job.status === 'COMPLETED'
  };
  if (locked) {
    result.vendorOwesPlatform = r2(locked.adminDue - locked.creditedToWallet);
    result.settled = { at: locked.settledAt, creditedToWallet: r2(locked.creditedToWallet), cashKept: r2(locked.cashKept), adminDue: r2(locked.adminDue) };
  }
  return result;
};

/** Material money already added to the CURRENT vendor's wallet when the advance came in. */
const materialGivenTo = (job) => (job.vendorId && String(job.materialAdvance?.vendorId || '') === String(job.vendorId?._id || job.vendorId) ? r2(job.materialAdvance.amount) : 0);

/** The vendor advance the CURRENT vendor holds (0 once it has been moved to their dues). */
const vendorAdvanceGivenTo = (job) => {
  const a = job.vendorAdvance;
  return job.vendorId && !a?.recoveredAt && String(a?.vendorId || '') === String(job.vendorId?._id || job.vendorId) ? r2(a.amount) : 0;
};

/** The figures a settled job was paid with, in the same shape as a live split. */
const lockedSplit = (p, billGstPct) => {
  const pct = (v) => (v === null || v === undefined ? null : v);
  // settled before the labour % existed: the vendor was paid the whole labour
  const labourPercent = p.vendorLabourPercent ?? 100;
  const labour = r2(p.labour ?? p.vendorShare);
  const labourInBill = Math.min(r2(p.total), labour);
  const material = r2(p.materialAmount); // 0 on jobs settled before material was passed on
  const labourShare = r2(labourInBill - p.vendorShare);
  const sgstPercent = pct(p.vendorSgstPercent);
  const cgstPercent = pct(p.vendorCgstPercent);
  return {
    total: r2(p.total),
    material,
    vendorReceives: r2(p.vendorNet + material),
    platform: {
      percent: p.total > 0 ? r2((p.platformShare * 100) / p.total) : 0,
      share: r2(p.platformShare),
      labourPercent: r2(100 - labourPercent),
      labourShare,
      otherShare: r2(p.platformShare - labourShare),
      gstPercent: p.platformGstPercent ?? billGstPct,
      gst: r2(p.platformGst),
      shareAfterGst: r2(p.platformShare - p.platformGst),
      commission: r2((p.vendorPlatformCommission || 0) + (p.vendorLevelCommission || 0)),
      netProfit: r2(p.platformNet)
    },
    vendor: {
      percent: p.vendorPercent,
      labour,
      labourPercent,
      share: r2(p.vendorShare),
      sgstPercent,
      cgstPercent,
      taxPercent: sgstPercent === null ? null : r2(sgstPercent + cgstPercent),
      sgst: r2(p.vendorSgst),
      cgst: r2(p.vendorCgst),
      taxableShare: r2(p.vendorShare - p.vendorSgst - p.vendorCgst),
      platformCommissionPercent: pct(p.vendorPlatformCommissionPercent),
      platformCommission: r2(p.vendorPlatformCommission),
      level: p.vendorLevel || null,
      levelCommissionPercent: pct(p.vendorLevelCommissionPercent),
      levelCommission: r2(p.vendorLevelCommission),
      netBeforeTds: r2(p.vendorNetBeforeTds || p.vendorNet),
      tdsPercent: pct(p.vendorTdsPercent),
      tds: r2(p.vendorTds),
      netPayout: r2(p.vendorNet)
    }
  };
};

/**
 * Painting Settings > "material money with the advance": adds it to the assigned vendor's wallet as soon as
 * the customer's advance has reached the platform (app, or received by admin), up to the advance (the
 * platform never gives money it has not received); the rest comes with the final payout. Called when the
 * vendor accepts and when the advance is paid. Once per vendor and job. An advance the vendor received is
 * already in their hand, so nothing is added.
 * Never throws.
 */
const releaseMaterialAtAdvance = async (jobId) => {
  const BEFORE_COMPLETION = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING'];
  try {
    const PaintingRateCard = require('../models/PaintingRateCard');
    if ((await PaintingRateCard.getCard()).payoutRules?.materialRelease !== 'advance') return null;
    const job = await PaintingJob.findById(jobId);
    if (!job || !job.vendorId || job.payout?.settled || !BEFORE_COMPLETION.includes(job.status)) return null;
    if (job.advance?.status !== 'paid' || !withPlatform(job.advance) || materialGivenTo(job) > 0) return null;

    const quotation = await require('../models/PaintingQuotation').findById(job.quotationId).lean();
    const material = r2(require('../utils/paintingPayoutSplit').materialAmountOf(quotation) ?? job.materialAmount ?? 0);
    const amount = r2(Math.min(material, Math.max(0, job.advance.amount - vendorAdvanceGivenTo(job))));
    if (!(amount > 0)) return null;

    // claim it first, so a double call cannot pay twice
    const claimed = await PaintingJob.findOneAndUpdate(
      { _id: job._id, vendorId: job.vendorId, status: { $in: BEFORE_COMPLETION }, 'payout.settled': { $ne: true }, 'materialAdvance.vendorId': { $ne: job.vendorId } },
      { $set: { materialAdvance: { vendorId: job.vendorId, amount, at: new Date() } } },
      { new: true }
    );
    if (!claimed) return null;

    const Vendor = require('../models/Vendor');
    try {
      const { rupeesToCredits } = require('../utils/walletCreditHelper');
      await Vendor.findByIdAndUpdate(job.vendorId, { $inc: { 'wallet.credits': await rupeesToCredits(amount), 'wallet.earnings': amount } });
    } catch (walletError) {
      await PaintingJob.updateOne({ _id: job._id }, { $set: { materialAdvance: { vendorId: null, amount: 0, at: null } } });
      throw walletError;
    }
    const rest = r2(material - amount);
    await require('../models/Transaction').create({
      userId: job.userId, vendorId: job.vendorId, zoneId: job.zoneId || null, amount, type: 'material_money', status: 'completed', paymentMethod: 'system',
      description: `Material money ₹${amount} for ${job.jobNumber} added to your wallet from the advance. Pay the shop for the material list.${rest > 0 ? ` ₹${rest} more comes with the payout.` : ''}`,
      metadata: { paintingJobId: String(job._id), type: 'painting_material', jobNumber: job.jobNumber, addedToWallet: true, fromAdvance: true }
    });
    await PaintingJob.updateOne({ _id: job._id }, { $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Material money given with the advance', note: `₹${amount} of ₹${material} added to the vendor wallet` } } });
    notify({ vendorId: job.vendorId, title: 'Material money added', message: `₹${amount} for ${job.jobNumber} was added to your wallet to pay the shop.`, relatedId: job._id, data: { jobId: job._id } });
    return { amount, material };
  } catch (e) {
    console.error('[PaintingJob] material release failed:', e);
    return null;
  }
};

/**
 * Painting Settings > "vendor advance": that % of the vendor's earning, added to their wallet after the
 * first day's work report, out of what is left of the customer advance the platform holds once the material money
 * (if given early) is taken. Called on a work report and when the advance is paid. Once per vendor and job.
 * Never throws.
 */
const releaseVendorAdvance = async (jobId) => {
  const RUNNING = ['IN_PROGRESS', 'COMPLETION_PENDING'];
  try {
    const PaintingRateCard = require('../models/PaintingRateCard');
    const card = await PaintingRateCard.getCard();
    const percent = Number(card.payoutRules?.vendorAdvancePercent) || 0;
    if (percent <= 0) return null;
    const job = await PaintingJob.findById(jobId);
    if (!job || !job.vendorId || job.payout?.settled || !RUNNING.includes(job.status)) return null;
    if (!(job.visits || []).some((v) => v.status === 'done')) return null;
    // a work report from somewhere else holds the advance until admin accepts it (utils/paintingSiteCheck.js)
    const siteCheck = require('../utils/paintingSiteCheck');
    if (siteCheck.rulesOf(card).enabled && siteCheck.flaggedVisits(job).length) return null;
    if (job.advance?.status !== 'paid' || !withPlatform(job.advance) || vendorAdvanceGivenTo(job) > 0) return null;

    const Vendor = require('../models/Vendor');
    const [quotation, vendor] = await Promise.all([
      require('../models/PaintingQuotation').findById(job.quotationId).lean(),
      Vendor.findById(job.vendorId).select('vendorType currentLevel').lean()
    ]);
    const split = await settlementOf(job, { quotation, vendor, fresh: true });
    const wanted = r2((split.vendor.netPayout * percent) / 100);
    const amount = r2(Math.min(wanted, Math.max(0, job.advance.amount - materialGivenTo(job))));
    if (!(amount > 0)) return null;

    // claim it first, so a double call cannot pay twice
    const claimed = await PaintingJob.findOneAndUpdate(
      {
        _id: job._id, vendorId: job.vendorId, status: { $in: RUNNING }, 'payout.settled': { $ne: true },
        $or: [{ 'vendorAdvance.vendorId': { $ne: job.vendorId } }, { 'vendorAdvance.recoveredAt': { $ne: null } }]
      },
      { $set: { vendorAdvance: { vendorId: job.vendorId, amount, percent, at: new Date(), recoveredAt: null } } },
      { new: true }
    );
    if (!claimed) return null;

    try {
      const { rupeesToCredits } = require('../utils/walletCreditHelper');
      await Vendor.findByIdAndUpdate(job.vendorId, { $inc: { 'wallet.credits': await rupeesToCredits(amount), 'wallet.earnings': amount } });
    } catch (walletError) {
      await PaintingJob.updateOne({ _id: job._id }, { $set: { vendorAdvance: { vendorId: null, amount: 0, percent: 0, at: null, recoveredAt: null } } });
      throw walletError;
    }
    await require('../models/Transaction').create({
      userId: job.userId, vendorId: job.vendorId, zoneId: job.zoneId || null, amount, type: 'earnings_credit', status: 'completed', paymentMethod: 'system',
      description: `Advance ₹${amount} on your earning for ${job.jobNumber} added to your wallet (${percent}% of ₹${split.vendor.netPayout}${amount < wanted ? ', limited to the advance received' : ''}). The rest comes after the work is complete.`,
      metadata: { paintingJobId: String(job._id), type: 'painting_vendor_advance', jobNumber: job.jobNumber, addedToWallet: true }
    });
    await PaintingJob.updateOne({ _id: job._id }, { $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Vendor advance given', note: `₹${amount} (${percent}% of the earning ₹${split.vendor.netPayout}) added to the vendor wallet` } } });
    notify({ vendorId: job.vendorId, title: 'Advance added', message: `₹${amount} advance for ${job.jobNumber} was added to your wallet.`, relatedId: job._id, data: { jobId: job._id } });
    return { amount, wanted };
  } catch (e) {
    console.error('[PaintingJob] vendor advance failed:', e);
    return null;
  }
};

/**
 * A cancelled job whose vendor was given an advance on their earning: it becomes that vendor's due to
 * admin. Once only. Material money is NOT taken back here (it may already be with the shop). Never throws.
 */
const recoverVendorAdvance = async (jobId) => {
  try {
    const job = await PaintingJob.findOneAndUpdate(
      { _id: jobId, status: 'CANCELLED', 'payout.settled': { $ne: true }, 'vendorAdvance.amount': { $gt: 0 }, 'vendorAdvance.recoveredAt': null },
      { $set: { 'vendorAdvance.recoveredAt': new Date() } },
      { new: true }
    );
    if (!job) return null;
    const { vendorId, amount } = job.vendorAdvance;
    let vendor;
    try {
      vendor = await require('../models/Vendor').findByIdAndUpdate(vendorId, { $inc: { 'wallet.dues': amount } }, { new: true });
    } catch (walletError) {
      await PaintingJob.updateOne({ _id: job._id }, { $set: { 'vendorAdvance.recoveredAt': null } });
      throw walletError;
    }
    await require('../models/Transaction').create({
      userId: job.userId, vendorId, zoneId: job.zoneId || null, amount, type: 'cash_collection', status: 'completed', paymentMethod: 'system',
      description: `Painting job ${job.jobNumber} was cancelled: the advance of ₹${amount} given to you is now due to admin.`,
      metadata: { paintingJobId: String(job._id), type: 'painting_advance_recovery', jobNumber: job.jobNumber }
    });
    await PaintingJob.updateOne({ _id: job._id }, { $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Vendor advance added to vendor dues', note: `₹${amount} (job cancelled)` } } });
    if (vendor) await require('./commissionService').enforceVendorCashLimit(vendor);
    notify({ vendorId, title: 'Advance to be returned', message: `${job.jobNumber} was cancelled. The ₹${amount} advance is now due to admin.`, relatedId: job._id, data: { jobId: job._id } });
    return { amount };
  } catch (e) {
    console.error('[PaintingJob] advance recovery failed:', e);
    return null;
  }
};

/**
 * Pays the vendor for a painting job — once the work is COMPLETE and everything the customer owes is PAID.
 *
 *   vendor earning N   (the vendor's % of the labour, minus taxes, commissions and TDS: see settlementOf)
 *   material money M   (passed on to the vendor, to pay the shop)       due to the vendor: N + M
 *   money the vendor holds in cash C   (cash / offline payments)        money the platform holds P   (online payments)
 *
 *   C < N + M  -> the platform owes the vendor the difference: credited to the vendor's WALLET
 *   C > N + M  -> the surplus is owed to admin (wallet DUES)
 *   cash the vendor already holds counts first towards N, then M (shown in the ledger, not added to the wallet)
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
      const [vendor, quotation] = await Promise.all([Vendor.findById(job.vendorId).select('vendorType currentLevel zoneId name businessName').lean(), PaintingQuotation.findById(job.quotationId).lean()]);
      const s = await settlementOf(claimed, { quotation, vendor, fresh: true });
      const N = r2(s.vendor.netPayout);
      const C = r2(s.heldBy.vendor);
      const P = r2(s.heldBy.platform);
      const M = r2(s.material);
      const early = materialGivenTo(claimed); // already in the wallet since the advance
      const earlyEarning = vendorAdvanceGivenTo(claimed);
      const materialLeft = r2(Math.max(0, M - early));
      const due = r2(N + M - early - earlyEarning); // still to reach the vendor (below 0: they were given too much)
      const earnCash = r2(Math.min(C, Math.max(0, N - earlyEarning)));
      const materialCash = r2(Math.min(C - earnCash, materialLeft));
      const cashKept = r2(earnCash + materialCash);
      const credit = r2(Math.max(0, due - C));
      const materialCredit = r2(Math.max(0, Math.min(credit, materialLeft - materialCash)));
      const earnCredit = r2(credit - materialCredit);
      const adminDue = r2(Math.max(0, C - due));

      const inc = {};
      if (credit > 0) { inc['wallet.credits'] = await rupeesToCredits(credit); inc['wallet.earnings'] = credit; }
      if (adminDue > 0) inc['wallet.dues'] = adminDue;
      if (C > 0) inc['wallet.totalCashCollected'] = C;
      let updatedVendor = null;
      if (Object.keys(inc).length) updatedVendor = await Vendor.findByIdAndUpdate(job.vendorId, { $inc: inc }, { new: true });

      const base = { userId: job.userId, vendorId: job.vendorId, zoneId: job.zoneId || vendor?.zoneId || null, metadata: { paintingJobId: String(job._id), type: 'painting_payout', jobNumber: job.jobNumber } };
      const lines = [];
      if (earnCredit > 0) lines.push({ ...base, type: 'earnings_credit', amount: earnCredit, status: 'completed', paymentMethod: 'system', description: `Painting payout ₹${earnCredit} for ${job.jobNumber} credited to your wallet (₹${P} of the customer's money is with the platform; your earning ₹${N}${earnCash > 0 ? `, ₹${earnCash} already collected in cash` : ''})`, metadata: { ...base.metadata, addedToWallet: true } });
      if (earnCash > 0) lines.push({ ...base, type: 'earnings_credit', amount: earnCash, status: 'completed', paymentMethod: 'system', description: `Cash earnings ₹${earnCash} for painting job ${job.jobNumber} (collected in cash, not added to wallet)`, metadata: { ...base.metadata, addedToWallet: false, isCash: true } });
      // material money is not an earning: its own ledger type, so it never counts in the vendor's earnings
      if (materialCredit > 0) lines.push({ ...base, type: 'material_money', amount: materialCredit, status: 'completed', paymentMethod: 'system', description: `Material money ₹${materialCredit} for ${job.jobNumber} added to your wallet. Pay the shop for the material list.`, metadata: { ...base.metadata, type: 'painting_material', addedToWallet: true } });
      if (materialCash > 0) lines.push({ ...base, type: 'material_money', amount: materialCash, status: 'completed', paymentMethod: 'system', description: `Material money ₹${materialCash} for ${job.jobNumber} kept from the cash you collected (not added to wallet). Pay the shop for the material list.`, metadata: { ...base.metadata, type: 'painting_material', addedToWallet: false, isCash: true } });
      if (adminDue > 0) lines.push({ ...base, type: 'cash_collection', amount: adminDue, status: 'completed', paymentMethod: 'cash', description: `COD Admin Due of ₹${adminDue} recorded for painting job ${job.jobNumber} (Cash collected: ₹${C}, Vendor earning: ₹${N}, Material money: ₹${M}${early > 0 ? `, of which ₹${early} was already given with the advance` : ''}${earlyEarning > 0 ? `, vendor advance already given ₹${earlyEarning}` : ''})` });
      if ((s.vendor.tds || 0) > 0) lines.push({ ...base, type: 'tds_deduction', amount: s.vendor.tds, status: 'completed', paymentMethod: 'system', description: `TDS ${s.vendor.tdsPercent}% on vendor earning ₹${s.vendor.netBeforeTds} for painting job ${job.jobNumber}`, metadata: { ...base.metadata, type: 'painting_tds', tdsRate: s.vendor.tdsPercent, tdsBase: s.vendor.netBeforeTds } });
      if (lines.length) await Transaction.insertMany(lines);

      const v = s.vendor;
      await PaintingJob.updateOne({ _id: job._id }, { $set: {
        'payout.labour': v.labour, 'payout.vendorLabourPercent': v.labourPercent,
        'payout.vendorSgstPercent': v.sgstPercent, 'payout.vendorCgstPercent': v.cgstPercent,
        'payout.vendorPlatformCommission': v.platformCommission, 'payout.vendorPlatformCommissionPercent': v.platformCommissionPercent,
        'payout.vendorLevel': v.level, 'payout.vendorLevelCommission': v.levelCommission, 'payout.vendorLevelCommissionPercent': v.levelCommissionPercent,
        'payout.vendorTdsPercent': v.tdsPercent, 'payout.platformGstPercent': s.platform.gstPercent,
        'payout.materialAmount': M, 'payout.materialEarly': early, 'payout.earningEarly': earlyEarning,
        'payout.vendorId': job.vendorId, 'payout.total': s.total, 'payout.vendorPercent': s.vendor.percent, 'payout.vendorShare': s.vendor.share,
        'payout.vendorSgst': s.vendor.sgst, 'payout.vendorCgst': s.vendor.cgst, 'payout.vendorNet': N, 'payout.vendorTds': s.vendor.tds || 0, 'payout.vendorNetBeforeTds': s.vendor.netBeforeTds || N,
        'payout.platformShare': s.platform.share, 'payout.platformGst': s.platform.gst, 'payout.platformNet': s.platform.netProfit,
        'payout.heldByVendor': C, 'payout.heldByPlatform': P, 'payout.creditedToWallet': r2(credit + early + earlyEarning), 'payout.cashKept': cashKept, 'payout.adminDue': adminDue
      }, $push: { timeline: { at: new Date(), byType: 'SYSTEM', byName: '', action: 'Vendor payout settled', note: `Earning ₹${N} (${v.labourPercent}% of labour ₹${v.labour} = ₹${v.share}, less tax and deductions). ${M > 0 ? `Material money ₹${M}. ` : ''}${credit > 0 ? `₹${credit} credited to the vendor wallet. ` : ''}${cashKept > 0 ? `₹${cashKept} kept in cash. ` : ''}${adminDue > 0 ? `₹${adminDue} due to admin.` : ''}`.trim() } } });

      if (adminDue > 0 && updatedVendor) await enforceVendorCashLimit(updatedVendor);
      const forShop = M > 0 ? ` Pay ₹${M} material money to the shop.` : '';
      notify({ vendorId: job.vendorId, title: 'Painting payout', message: `${credit > 0 ? `₹${credit} for ${job.jobNumber} was added to your wallet.` : adminDue > 0 ? `${job.jobNumber} is settled. ₹${adminDue} is due to admin from the cash you collected.` : `${job.jobNumber} is settled. Your earning ₹${N} was collected in cash.`}${forShop}`, relatedId: job._id, data: { jobId: job._id } });
      return { N, M, C, P, credit, cashKept, adminDue };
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

module.exports = { releaseVendorAdvance, recoverVendorAdvance, vendorAdvanceGivenTo, releaseMaterialAtAdvance, materialGivenTo, settlementOf, settleJobPayout, applyDefaultAdvance, PaintingJob, dayKeyOf, todayKey, dateOfKey, toDayKey, log, notify, notifyAdmins, emitToVendors, openJobForAcceptedQuote, maskAadhaar };
