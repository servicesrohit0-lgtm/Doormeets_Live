const Booking = require('../../models/Booking');
const { BOOKING_STATUS } = require('../../utils/constants');
const timerService = require('../../services/minuteTimerService');

// Vendor's live service timer for MINUTE_BASED bookings — see services/minuteTimerService.js for
// the money model. Start: after the vendor has arrived and verified the visit. End: when the work
// stops; that freezes the extra-time charge which the bill then picks up as an ordinary add-on
// (taxed, commissioned and collected exactly like any other add-on).

const loadOwnBooking = async (req) => {
  const vendorId = req.user.id;
  const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';
  const query = { _id: req.params.id };
  if (isWorkerRole) query.workerId = vendorId; else query.vendorId = vendorId;
  return Booking.findOne(query);
};

const emitUpdate = (req, booking) => {
  const io = req.app.get('io');
  if (!io) return;
  const payload = { bookingId: booking._id, status: booking.status, message: 'Service timer updated' };
  io.to(`user_${booking.userId}`).emit('booking_updated', payload);
  if (booking.vendorId) io.to(`vendor_${booking.vendorId}`).emit('booking_updated', payload);
};

// Runs createOrUpdateBill for this booking with the vendor's own request (auth, socket app and all) and
// no vendor-typed services: the timer's extra time is injected by the bill controller itself. If a
// bill with OTHER add-ons already exists, rebuilding it here would drop them, so the extra is folded
// into that bill instead (same settlement cascade) and finalAmount raised by the same amount.
const buildExtraTimeBill = async (req, booking) => {
  try {
    const VendorBill = require('../../models/VendorBill');
    const existing = await VendorBill.findOne({ bookingId: booking._id });
    const hasOtherAddons = !!existing && (existing.services || []).some((sv) => sv.isOriginal === false && !/^Extra time \(/.test(sv.name || ''));

    if (hasOtherAddons) {
      const { folded } = await timerService.foldTimerExtraIntoBill(existing, booking);
      if (folded) {
        const added = Number(booking.minuteTimer.extraChargeTotal) || Number(booking.minuteTimer.extraCharge) || 0;
        await Booking.updateOne({ _id: booking._id }, { $inc: { finalAmount: added, userPayableAmount: added } });
      }
      return { ok: true };
    }

    const { createOrUpdateBill } = require('../vendorControllers/vendorBillController');
    const shimReq = Object.create(req);
    shimReq.params = { bookingId: String(booking._id) };
    shimReq.body = { services: [] };
    const result = await new Promise((resolve) => {
      const shimRes = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { resolve({ status: this.statusCode, body }); return this; }
      };
      Promise.resolve(createOrUpdateBill(shimReq, shimRes)).catch((e) => resolve({ status: 500, body: { message: e.message } }));
    });
    if (result.status >= 400) {
      console.error('[MinuteTimer] Billing the extra time failed:', result.status, result.body?.message);
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error('[MinuteTimer] Billing the extra time threw:', err);
    return { ok: false };
  }
};

exports.startMinuteTimer = async (req, res) => {
  try {
    const booking = await loadOwnBooking(req);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!(await timerService.isMinuteBooking(booking))) {
      return res.status(400).json({ success: false, message: 'This booking is not a minute-based service.' });
    }
    if (![BOOKING_STATUS.VISITED, BOOKING_STATUS.IN_PROGRESS].includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'Reach the customer\'s location and verify the visit before starting the timer.' });
    }
    if (booking.minuteTimer?.startedAt) {
      // Idempotent: a double tap / second device just gets the running timer back.
      return res.status(200).json({ success: true, message: 'Timer already started', data: booking, serverNow: Date.now() });
    }

    const row = await timerService.resolveRow(booking);
    const bookedMinutes = timerService.parseBookedMinutes(booking) || Number(row?.minimumMinutes) || 0;
    if (!bookedMinutes) {
      return res.status(400).json({ success: false, message: 'Could not determine the booked duration for this booking.' });
    }

    booking.minuteTimer = {
      bookedMinutes,
      startedAt: new Date(),
      endedAt: null,
      elapsedSeconds: 0,
      ratePer10: Number(row?.pricePerMinute) || 0,
      vendorRatePer10: Number(row?.vendorPayoutExtra) || 0,
      gstIncluded: row ? row.gstIncluded !== false : true,
      extraBlocks: 0,
      extraMinutes: 0,
      extraCharge: 0,
      extraVendorPayout: 0
    };
    booking.markModified('minuteTimer');
    await booking.save();
    emitUpdate(req, booking);

    res.status(200).json({ success: true, message: 'Timer started', data: booking, serverNow: Date.now() });
  } catch (error) {
    console.error('Start minute timer error:', error);
    res.status(500).json({ success: false, message: 'Failed to start the timer' });
  }
};

exports.endMinuteTimer = async (req, res) => {
  try {
    const booking = await loadOwnBooking(req);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const t = booking.minuteTimer;
    if (!t || !t.startedAt) {
      return res.status(400).json({ success: false, message: 'The timer has not been started.' });
    }
    if (t.endedAt) {
      return res.status(200).json({ success: true, message: 'Timer already ended', data: booking, serverNow: Date.now() });
    }

    const endedAt = new Date();
    const elapsedSeconds = Math.max(0, Math.floor((endedAt.getTime() - new Date(t.startedAt).getTime()) / 1000));
    const extra = timerService.computeExtra({
      bookedMinutes: t.bookedMinutes,
      elapsedSeconds,
      ratePer10: t.ratePer10,
      vendorRatePer10: t.vendorRatePer10
    });

    t.endedAt = endedAt;
    t.elapsedSeconds = elapsedSeconds;
    t.extraBlocks = extra.extraBlocks;
    t.extraMinutes = extra.extraMinutes;
    t.extraCharge = extra.extraCharge;
    // GST-inclusive amount the customer will be billed (see buildTimerExtraItem).
    const Settings = require('../../models/Settings');
    const settings = await Settings.findOne({ type: 'global' }).select('serviceGstPercentage').lean();
    const gstPct = settings?.serviceGstPercentage ?? 18;
    t.extraChargeTotal = parseFloat((t.gstIncluded === false ? extra.extraCharge * (1 + gstPct / 100) : extra.extraCharge).toFixed(2));
    t.extraVendorPayout = extra.extraVendorPayout;
    booking.markModified('minuteTimer');
    await booking.save();

    // Extra time is billed the moment the timer ends, through the very same path as an add-on the
    // vendor adds by hand (vendorBillController.createOrUpdateBill): it builds/updates the bill with
    // the extra as a taxed, commissioned add-on line, raises finalAmount, and tells the customer
    // what to pay. For an already-paid (online) booking that leaves finalAmount > totalAmount, which
    // is exactly what the vendor's Work Done step and the customer's app read as "add-on payment
    // pending" — so the vendor gets the cash-collect prompt and the customer can pay online instead.
    let billing = null;
    if (extra.extraCharge > 0) {
      billing = await buildExtraTimeBill(req, booking);
      if (billing?.ok) {
        await Booking.updateOne({ _id: booking._id }, { $set: { 'minuteTimer.billed': true } });
      }
    }

    const fresh = await Booking.findById(booking._id);
    emitUpdate(req, fresh || booking);

    res.status(200).json({
      success: true,
      message: billing && !billing.ok ? 'Timer ended, but the extra time could not be billed yet — it will be added when you complete the work.' : 'Timer ended',
      data: fresh || booking,
      serverNow: Date.now()
    });
  } catch (error) {
    console.error('End minute timer error:', error);
    res.status(500).json({ success: false, message: 'Failed to end the timer' });
  }
};
