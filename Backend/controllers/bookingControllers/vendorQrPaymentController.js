const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');

const sameId = (a, b) => String(a || '') === String(b || '');

const amountDueForQr = async (booking) => {
  const lifecycle = require('../../services/visitLifecycleService');
  if (lifecycle.isMultiVisitBooking(booking)) {
    const visit = await lifecycle.getCurrentVisit(booking);
    if (visit && !lifecycle.isLastVisit(booking, visit)) {
      return lifecycle.computeVisitGrossAmount(Number(booking.finalAmount) || 0, lifecycle.resolveTotalVisits(booking), visit.visitNumber);
    }
  }
  const advancePaid = booking.paymentMethod === 'pay_at_home' && booking.paymentStatus === 'partially_paid'
    ? Number(booking.codAdvanceAmount) || 0
    : 0;
  const priorVisitsPaid = Number(booking.multiVisitCollectedAmount) || 0;
  return Math.max(0, Number(booking.finalAmount || booking.userPayableAmount || 0) - advancePaid - priorVisitsPaid);
};

exports.getVendorPaymentQr = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id).select('vendorId workerId status finalAmount userPayableAmount paymentStatus paymentMethod codAdvanceAmount multiVisitCollectedAmount totalVisits currentVisitNumber vendorQrPayment');
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const callerId = req.user.id || req.user._id;
    const callerRole = String(req.user.role || req.user.userType || '').toLowerCase();
    const assigned = sameId(booking.vendorId, callerId) || sameId(booking.workerId, callerId);
    if (!assigned && !['admin', 'super_admin', 'city_admin', 'zone_admin'].includes(callerRole)) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this booking' });
    }
    if (booking.status !== 'work_done') return res.status(400).json({ success: false, message: 'Vendor QR is available after work is marked done' });
    if (['success', 'paid', 'completed'].includes(String(booking.paymentStatus || '').toLowerCase())) {
      return res.status(400).json({ success: false, message: 'This booking is already paid' });
    }
    const vendor = await Vendor.findById(booking.vendorId).select('paymentQrCode name businessName').lean();
    if (!vendor?.paymentQrCode) return res.status(404).json({ success: false, message: 'This vendor does not have a payment QR yet' });
    const amount = await amountDueForQr(booking);
    if (!(amount > 0)) return res.status(400).json({ success: false, message: 'This booking has no remaining amount to collect' });
    return res.json({
      success: true,
      data: {
        qrImageUrl: vendor.paymentQrCode,
        vendorName: vendor.businessName || vendor.name,
        amount,
        claim: booking.vendorQrPayment || null
      }
    });
  } catch (error) {
    console.error('Get vendor payment QR error:', error);
    return res.status(500).json({ success: false, message: 'Could not load vendor payment QR' });
  }
};

exports.submitVendorQrPayment = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const callerId = req.user.id || req.user._id;
    if (!sameId(booking.vendorId, callerId) && !sameId(booking.workerId, callerId)) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this booking' });
    }
    if (booking.status !== 'work_done') return res.status(400).json({ success: false, message: 'Work must be marked done before reporting payment' });
    if (['success', 'paid', 'completed'].includes(String(booking.paymentStatus || '').toLowerCase())) {
      return res.status(400).json({ success: false, message: 'This booking is already paid' });
    }
    const vendor = await Vendor.findById(booking.vendorId).select('paymentQrCode').lean();
    if (!vendor?.paymentQrCode) return res.status(400).json({ success: false, message: 'Admin has not added a payment QR for this vendor' });
    const utr = String(req.body.utr || '').trim().replace(/\s+/g, '');
    if (utr.length < 6 || utr.length > 40) return res.status(400).json({ success: false, message: 'Enter a valid UTR or transaction reference (6–40 characters)' });
    if (booking.vendorQrPayment?.status === 'pending') return res.status(409).json({ success: false, message: 'Payment is already waiting for admin verification' });

    const amount = await amountDueForQr(booking);
    if (!(amount > 0)) return res.status(400).json({ success: false, message: 'Booking payment amount is invalid' });
    const reusedUtr = await Booking.exists({ _id: { $ne: booking._id }, 'vendorQrPayment.utr': utr, 'vendorQrPayment.status': { $in: ['pending', 'verified'] } });
    if (reusedUtr) return res.status(409).json({ success: false, message: 'This UTR has already been used for another booking' });
    booking.vendorQrPayment = { status: 'pending', utr, amount, submittedAt: new Date(), reviewedAt: null, reviewedBy: null, rejectionReason: '' };
    booking.paymentMethod = 'vendor_qr';
    await booking.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', { bookingId: booking._id, vendorQrPaymentStatus: 'pending' });
      io.to(`vendor_${booking.vendorId}`).emit('booking_updated', { bookingId: booking._id, vendorQrPaymentStatus: 'pending' });
    }
    return res.status(200).json({ success: true, message: 'Payment reference submitted for admin verification', data: booking.vendorQrPayment });
  } catch (error) {
    console.error('Submit vendor QR payment error:', error);
    return res.status(500).json({ success: false, message: 'Could not submit payment reference' });
  }
};

exports.reviewVendorQrPayment = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.vendorQrPayment?.status !== 'pending') {
      return res.status(409).json({ success: false, message: 'There is no vendor QR payment waiting for review' });
    }
    const action = String(req.body.action || '').toLowerCase();
    if (!['verify', 'reject'].includes(action)) return res.status(400).json({ success: false, message: 'Choose verify or reject' });
    booking.vendorQrPayment.reviewedAt = new Date();
    booking.vendorQrPayment.reviewedBy = req.user.id || req.user._id;
    if (action === 'verify') {
      booking.vendorQrPayment.status = 'verified';
      booking.paymentMethod = 'vendor_qr';
      booking.paymentId = booking.vendorQrPayment.utr;
      booking.cashCollected = false;
      const lifecycle = require('../../services/visitLifecycleService');
      if (lifecycle.isMultiVisitBooking(booking)) {
        const visit = await lifecycle.getCurrentVisit(booking);
        if (visit && !lifecycle.isLastVisit(booking, visit)) {
          const BookingVisit = require('../../models/BookingVisit');
          const locked = await BookingVisit.updateOne({ _id: visit._id, status: { $ne: 'completed' } }, { $set: { status: 'completed' } });
          if (!locked.modifiedCount) return res.status(409).json({ success: false, message: 'This visit payment has already been processed' });
          const result = await lifecycle.settleIntermediateVisitPayment({ booking, visit, isCash: true, grossAmount: Number(booking.vendorQrPayment.amount) || 0 });
          await booking.save();
          const io = req.app.get('io');
          if (io) {
            const update = { bookingId: booking._id, status: result.booking.status, visitNumber: visit.visitNumber, visitCompleted: true, paymentStatus: result.booking.paymentStatus, vendorQrPaymentStatus: 'verified' };
            io.to(`user_${booking.userId}`).emit('booking_updated', update);
            if (booking.vendorId) io.to(`vendor_${booking.vendorId}`).emit('booking_updated', update);
          }
          return res.json({ success: true, message: `Visit ${visit.visitNumber} vendor QR payment verified`, data: booking.vendorQrPayment });
        }
      }
      booking.paymentStatus = 'success';
    } else {
      booking.vendorQrPayment.status = 'rejected';
      booking.vendorQrPayment.rejectionReason = String(req.body.reason || 'Payment could not be verified').trim().slice(0, 300);
      booking.paymentStatus = 'pending';
    }
    await booking.save();

    const io = req.app.get('io');
    if (io) {
      const update = { bookingId: booking._id, paymentStatus: booking.paymentStatus, vendorQrPaymentStatus: booking.vendorQrPayment.status };
      io.to(`user_${booking.userId}`).emit('booking_updated', update);
      if (booking.vendorId) io.to(`vendor_${booking.vendorId}`).emit('booking_updated', update);
    }
    return res.json({ success: true, message: action === 'verify' ? 'Vendor QR payment verified' : 'Vendor QR payment rejected', data: booking.vendorQrPayment });
  } catch (error) {
    console.error('Review vendor QR payment error:', error);
    return res.status(500).json({ success: false, message: 'Could not review vendor QR payment' });
  }
};
