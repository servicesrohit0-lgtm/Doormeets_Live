const Booking = require('../models/Booking');
const Settings = require('../models/Settings');
const MaskedCallLog = require('../models/MaskedCallLog');
const { initiateMaskedCall } = require('../services/callMaskingService');

// Same stages at which the real number used to be revealed (see phoneRevealedStatuses in
// userBookingController): calling opens only once the professional has started the journey.
const ACTIVE_CALL_STATUSES = new Set([
  'journey_started', 'visited', 'in_progress', 'work_done', 'work_done_submitted',
  'final_settlement', 'completed'
]);

const sameId = (left, right) => String(left?._id || left || '') === String(right?._id || right || '');

exports.callBookingParty = async (req, res) => {
  const role = String(req.userRole || req.user?.role || '').toUpperCase();
  const initiatorId = req.userId || req.user?.id || req.user?._id;
  let booking;

  try {
    booking = await Booking.findById(req.params.id)
      .populate('userId', 'phone')
      .populate('vendorId', 'phone callMaskingAgentId')
      .populate('workerId', 'phone callMaskingAgentId')
      .lean();

    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    const isCustomer = role === 'USER' && sameId(booking.userId, initiatorId);
    const isVendor = role === 'VENDOR' && sameId(booking.vendorId, initiatorId);
    const isWorker = role === 'WORKER' && sameId(booking.workerId, initiatorId);
    if (!isCustomer && !isVendor && !isWorker) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this booking.' });
    }

    const settings = await Settings.findOne({ type: 'global' })
      .select('numberMaskingEnabled numberMaskingIvrNumber numberMaskingIvrId')
      .lean();

    // The frontend preserves its exact existing tel: behaviour when this is false.
    if (!settings?.numberMaskingEnabled) {
      return res.json({ success: true, maskingEnabled: false });
    }

    if (!ACTIVE_CALL_STATUSES.has(String(booking.status || '').toLowerCase())) {
      return res.status(409).json({ success: false, message: 'Calling is not available at this booking stage.' });
    }

    const professional = booking.workerId || booking.vendorId;
    const professionalType = booking.workerId ? 'Worker' : 'Vendor';
    if (!professional || !booking.userId?.phone) {
      return res.status(409).json({ success: false, maskingEnabled: true, message: 'Both parties must be assigned before calling.' });
    }

    // Always ring the professional (agent) first, then connect the customer — regardless of who taps Call.
    const firstDial = 'agent';
    const result = await initiateMaskedCall({
      settings,
      customerPhone: booking.userId.phone,
      professionalPhone: professional.phone,
      professionalAgentId: professional.callMaskingAgentId,
      firstDial,
      bookingNumber: booking.bookingNumber
    });

    await MaskedCallLog.create({
      bookingId: booking._id,
      initiatorRole: role,
      initiatorId,
      professionalType,
      professionalId: professional._id,
      providerCallId: result.providerCallId,
      firstDial,
      status: 'initiated'
    });

    return res.json({
      success: true,
      maskingEnabled: true,
      initiated: true,
      message: result.message
    });
  } catch (error) {
    console.error('[CallMasking] initiation failed:', error.message);
    try {
      const professional = booking?.workerId || booking?.vendorId;
      if (booking && professional && initiatorId && ['USER', 'VENDOR', 'WORKER'].includes(role)) {
        await MaskedCallLog.create({
          bookingId: booking._id,
          initiatorRole: role,
          initiatorId,
          professionalType: booking.workerId ? 'Worker' : 'Vendor',
          professionalId: professional._id,
          firstDial: 'agent',
          status: 'failed',
          errorMessage: String(error.message || 'Provider error').slice(0, 500)
        });
      }
    } catch (logError) {
      console.error('[CallMasking] failed to save audit log:', logError.message);
    }
    return res.status(error.code === 'MASKING_NOT_CONFIGURED' ? 503 : 502).json({
      success: false,
      maskingEnabled: true,
      code: error.code || 'MASKING_PROVIDER_ERROR',
      message: error.message || 'Masked call could not be initiated.'
    });
  }
};
