const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');
const Transaction = require('../../models/Transaction');
const { PAYMENT_STATUS, BOOKING_STATUS } = require('../../utils/constants');
const { recordBookingEarning } = require('../../services/earningTrackerService');
const { createQRCode, getQRCodePayments } = require('../../services/razorpayService');

/**
 * bill.grandTotal is always a GROSS figure — built from basePrice/GST/instant markup/add-ons,
 * with NONE of the promo/voucher/loyalty/wallet reductions already applied to the booking at
 * creation time (see userBookingController.js) ever subtracted from it. What the customer
 * actually owes is that gross figure minus those reductions — the exact same
 * "customerPayable = grandTotal - priorReductions" fix already applied in
 * vendorBillController.js#createOrUpdateBill and vendorBookingController.js's self-job
 * completion. This file independently reimplemented `booking.finalAmount = bill.grandTotal` in
 * three places without it, so a promo/voucher/loyalty discount silently reappeared in full the
 * moment a booking with an on-site add-on got paid through any of the paths below (cash
 * collection, QR auto-verify, manual QR confirm).
 */
const grossToCustomerPayable = (booking, grossAmount) => {
  const priorReductions = (Number(booking.promoDiscountAmount) || 0)
    + (Number(booking.voucherDiscountAmount) || 0)
    + (Number(booking.loyaltyDiscountAmount) || 0)
    + (Number(booking.walletAmountApplied) || 0);
  return Math.max(0, parseFloat((Number(grossAmount || 0) - priorReductions).toFixed(2)));
};

/**
 * Multi-visit bookings: an intermediate (non-final) visit is only ever paid for its OWN slice
 * of the booking, never the whole package price — so these two helpers never touch
 * booking.finalAmount/userPayableAmount (those describe the WHOLE booking and later visits, plus
 * the final settlement, still need them intact). initiateCashCollection/confirmCashCollection
 * below detect this case and delegate here instead of running their normal whole-booking logic.
 */
const initiateIntermediateVisitCollection = async (booking, currentVisit, req, res) => {
  try {
    const visitLifecycle = require('../../services/visitLifecycleService');
    const totalVisits = visitLifecycle.resolveTotalVisits(booking);
    const visitShare = visitLifecycle.computeVisitGrossAmount(Number(booking.finalAmount) || 0, totalVisits, currentVisit.visitNumber);

    // Extra items the vendor added for THIS visit (e.g. a part replaced on-site) — the
    // non-multi-visit/final-visit path right below in exports.initiateCashCollection already
    // reads and bills these; this intermediate-visit path silently dropped them entirely, always
    // billing only the flat per-visit share regardless of what the vendor's own "Collect Cash"
    // modal had just added and totalled up client-side. The customer's OTP bill notification
    // (and the amount they were actually asked to pay) then undercounted every visit that had an
    // add-on, by exactly the add-on's price.
    const { extraItems } = req.body;
    let visitExtraTotal = 0;
    if (extraItems && Array.isArray(extraItems) && extraItems.length > 0) {
      booking.workDoneDetails = {
        ...booking.workDoneDetails,
        items: extraItems.map(item => ({
          title: item.name || item.title,
          qty: Number(item.qty) || Number(item.quantity) || 1,
          price: Number(item.price) || 0
        }))
      };
      booking.extraCharges = extraItems.map(item => ({
        name: item.name || item.title,
        quantity: Number(item.qty) || Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        total: (Number(item.qty) || Number(item.quantity) || 1) * (Number(item.price) || 0)
      }));
      visitExtraTotal = booking.extraCharges.reduce((sum, item) => sum + item.total, 0);
      booking.extraChargesTotal = visitExtraTotal;
      booking.markModified('workDoneDetails');
      booking.markModified('extraCharges');
    }

    const netAmountToCollect = parseFloat((visitShare + visitExtraTotal).toFixed(2));

    if (netAmountToCollect <= 0) {
      return res.status(400).json({ success: false, message: 'This visit has already been fully paid.' });
    }

    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const skipCustomerOtp = isAdminNoOtpBooking(booking);
    const otp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
    if (!skipCustomerOtp) {
      booking.customerConfirmationOTP = otp;
      booking.paymentOtp = otp;
    }
    booking.qrPaymentInitiated = false;
    await booking.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        visitNumber: currentVisit.visitNumber,
        netAmountToCollect,
        qrPaymentInitiated: false,
        ...(skipCustomerOtp ? {} : { customerConfirmationOTP: otp, paymentOtp: otp })
      });
    }

    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        userId: booking.userId,
        type: 'work_done',
        title: `Visit ${currentVisit.visitNumber} Payment Request`,
        message: skipCustomerOtp
          ? `Bill for Visit ${currentVisit.visitNumber}: ₹${netAmountToCollect}. Please verify and pay.`
          : `Bill for Visit ${currentVisit.visitNumber}: ₹${netAmountToCollect}. OTP: ${otp}. Please verify and share OTP.`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high',
        pushData: {
          type: 'work_done',
          bookingId: booking._id.toString(),
          visitNumber: currentVisit.visitNumber,
          ...(skipCustomerOtp ? {} : { paymentOtp: otp }),
          link: `/user/booking/${booking._id}`
        }
      });
    } catch (notificationError) {
      console.error('Notification error in initiateIntermediateVisitCollection:', notificationError);
    }

    return res.status(200).json({
      success: true,
      message: 'Visit bill finalized',
      totalAmount: netAmountToCollect,
      netAmountToCollect
    });
  } catch (error) {
    console.error('Initiate intermediate visit collection error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const confirmIntermediateVisitCollection = async (booking, currentVisit, amount, req, res, isCash = true) => {
  try {
    const visitLifecycle = require('../../services/visitLifecycleService');
    const BookingVisit = require('../../models/BookingVisit');

    // Atomic guard scoped to the VISIT, not the booking — the whole-booking lock used by the
    // final-visit path (booking.cashCollected) means "this booking is fully paid" and would
    // permanently hide the Collect Payment card on every visit still to come if reused here.
    const lockResult = await BookingVisit.updateOne(
      { _id: currentVisit._id, status: { $ne: 'completed' } },
      { $set: { status: 'completed' } }
    );
    if (lockResult.modifiedCount === 0) {
      console.log(`[Race Condition Prevented] Visit ${currentVisit._id} already processed.`);
      return res.status(200).json({
        success: true,
        message: 'Visit payment already confirmed',
        data: { bookingId: booking._id }
      });
    }

    const totalVisits = visitLifecycle.resolveTotalVisits(booking);
    // The online/QR path (verifyOnlinePayment) always calls this with amount=undefined — falls
    // back to the flat per-visit share plus whatever extras initiateIntermediateVisitCollection
    // already billed onto booking.extraChargesTotal for this visit, so an add-on isn't silently
    // dropped there either.
    const grossAmount = amount !== undefined
      ? Number(amount)
      : parseFloat((visitLifecycle.computeVisitGrossAmount(Number(booking.finalAmount) || 0, totalVisits, currentVisit.visitNumber) + (Number(booking.extraChargesTotal) || 0)).toFixed(2));

    const result = await visitLifecycle.settleIntermediateVisitPayment({
      booking,
      visit: currentVisit,
      isCash,
      grossAmount
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: result.booking.status,
        visitNumber: currentVisit.visitNumber,
        visitCompleted: true,
        visitSummary: result.visitSummary,
        message: `Visit ${currentVisit.visitNumber} payment recorded!`
      });
    }

    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        userId: booking.userId,
        type: 'payment_received',
        title: `Payment Received (${isCash ? 'Cash' : 'Online'})`,
        message: `Payment of ₹${grossAmount} received ${isCash ? 'in cash' : 'online'} for Visit ${currentVisit.visitNumber}. Next visit scheduled. Thanks!`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high'
      });
    } catch (notifyErr) {
      console.error('[ConfirmIntermediateVisit] Notification failed:', notifyErr);
    }

    return res.status(200).json({
      success: true,
      message: `Visit ${currentVisit.visitNumber} payment confirmed. Ready for visit ${result.nextVisitNumber}.`,
      data: {
        bookingId: booking._id,
        amount: grossAmount,
        visitCompleted: true,
        hasMoreVisits: true,
        nextVisitNumber: result.nextVisitNumber,
        visitSummary: result.visitSummary
      }
    });
  } catch (error) {
    console.error('[ConfirmIntermediateVisit] error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Initiate Online Collection (Show QR Code)
 */
exports.initiateOnlineCollection = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // Multi-visit: an intermediate visit's QR code is only ever for its own slice of the
    // booking — booking.finalAmount must stay untouched (it describes the WHOLE booking, which
    // later visits and the final settlement still need intact) and netAmountToCollect must be
    // this visit's slice, not the whole package price.
    const visitLifecycleForOnline = require('../../services/visitLifecycleService');
    let isIntermediateVisit = false;
    let currentVisitForOnline = null;
    if (visitLifecycleForOnline.isMultiVisitBooking(booking)) {
      currentVisitForOnline = await visitLifecycleForOnline.getCurrentVisit(booking);
      isIntermediateVisit = !!(currentVisitForOnline && !visitLifecycleForOnline.isLastVisit(booking, currentVisitForOnline));
    }

    const { totalAmount, extraItems } = req.body;
    let netAmountToCollect;

    if (isIntermediateVisit) {
      const totalVisits = visitLifecycleForOnline.resolveTotalVisits(booking);
      netAmountToCollect = visitLifecycleForOnline.computeVisitGrossAmount(Number(booking.finalAmount) || 0, totalVisits, currentVisitForOnline.visitNumber);
    } else {
      // A booking that WAS multi-visit reaches this branch on its LAST visit — booking.finalAmount
      // is already the correct WHOLE-package price (set once at booking creation), and must stay
      // that way. The vendor app's "Collect Payment" card shows THIS visit's own slice as the
      // amount due and used to send that same slice back as `totalAmount`, which silently shrank
      // finalAmount from the real package price down to one visit's share — so earlier visits'
      // already-collected money then got billed again on top of it. Only a genuinely single-visit
      // booking may have its total adjusted here.
      const wasMultiVisit = visitLifecycleForOnline.isMultiVisitBooking(booking);
      if (!wasMultiVisit && totalAmount !== undefined && !isNaN(parseFloat(totalAmount))) {
        booking.finalAmount = parseFloat(totalAmount);
        booking.userPayableAmount = parseFloat(totalAmount);
      }

      if (!booking.finalAmount || booking.finalAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid payment amount' });
      }

      // Calculate completed payments already paid — basePrice + tax was being subtracted
      // unconditionally here, as if the base service amount is always pre-paid. For a plain cash /
      // pay-on-completion booking nothing has actually been paid yet at this point, so this showed
      // "Remaining: ₹99" (finalAmount minus the untouched base+tax) instead of the real ₹248 total
      // due. The only case where an amount has genuinely already changed hands before this screen
      // is a pay_at_home booking whose COD advance was confirmed paid (paymentStatus flips to
      // 'partially_paid' when that happens — see verifyPaymentWebhook), OR a multi-visit booking
      // whose earlier visits were already collected (booking.multiVisitCollectedAmount, written by
      // settleIntermediateVisitPayment) — everything else owes the full finalAmount.
      const codAdvancePaid = (booking.paymentMethod === 'pay_at_home' && booking.paymentStatus === 'partially_paid')
        ? (booking.codAdvanceAmount || 0)
        : 0;
      const priorVisitsPaid = Number(booking.multiVisitCollectedAmount) || 0;
      const amountAlreadyPaid = codAdvancePaid + priorVisitsPaid;
      netAmountToCollect = Math.max(0, booking.finalAmount - amountAlreadyPaid);
    }

    if (netAmountToCollect <= 0) {
      return res.status(400).json({ success: false, message: 'This booking has already been fully paid.' });
    }

    // Store extra items for proper commission calculation
    if (extraItems && Array.isArray(extraItems) && extraItems.length > 0) {
      booking.workDoneDetails = {
        ...booking.workDoneDetails,
        items: extraItems.map(item => ({
          title: item.name || item.title,
          qty: Number(item.qty) || Number(item.quantity) || 1,
          price: Number(item.price) || 0
        }))
      };

      booking.extraCharges = extraItems.map(item => ({
        name: item.name || item.title,
        quantity: Number(item.qty) || Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        total: (Number(item.qty) || Number(item.quantity) || 1) * (Number(item.price) || 0)
      }));

      booking.extraChargesTotal = booking.extraCharges.reduce((sum, item) => sum + item.total, 0);
      booking.markModified('workDoneDetails');
      booking.markModified('extraCharges');
    }

    // Create QR Code for remaining amount
    const qrResult = await createQRCode(
      netAmountToCollect,
      booking.bookingNumber,
      {
        bookingId: booking._id.toString(),
        type: 'worker_initiated_online'
      }
    );

    if (!qrResult.success) {
      return res.status(500).json({ success: false, message: qrResult.error });
    }

    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const skipCustomerOtp = isAdminNoOtpBooking(booking);

    const otp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
    if (!skipCustomerOtp) {
      booking.customerConfirmationOTP = otp;
      booking.paymentOtp = otp;
    }

    // Store QR ID to track later
    booking.razorpayQrId = qrResult.qrCodeId;
    booking.paymentMethod = 'online'; // Mark as online as soon as QR is shown
    await booking.save();

    // Emit socket event to user with full bill details & OTP
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        finalAmount: booking.finalAmount,
        netAmountToCollect: netAmountToCollect,
        workDoneDetails: booking.workDoneDetails,
        qrPaymentInitiated: true,
        ...(skipCustomerOtp ? {} : { customerConfirmationOTP: otp, paymentOtp: otp })
      });
    }

    // Send Push Notification with OTP
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        userId: booking.userId,
        type: 'work_done',
        title: 'Payment Request & Bill Ready',
        message: skipCustomerOtp
          ? `Bill: ₹${booking.finalAmount} (Remaining: ₹${netAmountToCollect}). Please verify bill and pay.`
          : `Bill: ₹${booking.finalAmount} (Remaining: ₹${netAmountToCollect}). OTP: ${otp}. Please verify bill and pay online or share OTP.`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high',
        pushData: {
          type: 'work_done',
          bookingId: booking._id.toString(),
          ...(skipCustomerOtp ? {} : { paymentOtp: otp }),
          link: `/user/booking/${booking._id}`
        }
      });
    } catch (notificationError) {
      console.error('Notification error in initiateOnlineCollection:', notificationError);
    }

    res.status(200).json({
      success: true,
      message: 'QR Code generated',
      data: {
        qrImageUrl: qrResult.imageUrl,
        paymentUrl: qrResult.paymentUrl,
        amount: netAmountToCollect,
        isManualUpi: qrResult.isManualUpi || false
      }
    });
  } catch (error) {
    console.error('Initiate online collection error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Initiate Cash Collection
 * Optional: Sends OTP to customer
 */
exports.initiateCashCollection = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // Allow cash, pay_at_home, online, plan_benefit AND bidding (for material/bidding jobs)
    const allowedMethods = ['cash', 'pay_at_home', 'plan_benefit', 'online', 'bidding'];
    if (!allowedMethods.includes(booking.paymentMethod)) {
      return res.status(400).json({ success: false, message: `This booking (${booking.paymentMethod}) is not eligible for cash collection` });
    }

    // Multi-visit: an intermediate visit only ever bills for its own slice of the booking —
    // divert before booking.finalAmount gets overwritten below with whatever amount this request
    // sends, which for an intermediate visit would be that visit's slice, not the whole booking's.
    const visitLifecycle = require('../../services/visitLifecycleService');
    if (visitLifecycle.isMultiVisitBooking(booking)) {
      const currentVisit = await visitLifecycle.getCurrentVisit(booking);
      if (currentVisit && !visitLifecycle.isLastVisit(booking, currentVisit)) {
        return initiateIntermediateVisitCollection(booking, currentVisit, req, res);
      }
    }

    // Optional: Update final total and extra items if provided during initiation
    const { totalAmount, extraItems } = req.body;
    // A booking that WAS multi-visit reaches here on its LAST visit — see the identical guard and
    // reasoning in initiateOnlineCollection above. booking.finalAmount must stay the whole-package
    // price; only a genuinely single-visit booking may have it overwritten here.
    const wasMultiVisitForCash = visitLifecycle.isMultiVisitBooking(booking);
    if (!wasMultiVisitForCash && totalAmount !== undefined) {
      booking.finalAmount = Number(totalAmount);
      // Assuming no partial payment has been made yet (as status is pending/work_done)
      booking.userPayableAmount = Number(totalAmount);
    }

    // Calculate completed payments already paid — basePrice + tax was being subtracted
    // unconditionally here, as if the base service amount is always pre-paid. For a plain cash /
    // pay-on-completion booking nothing has actually been paid yet at this point, so this showed
    // "Remaining: ₹99" (finalAmount minus the untouched base+tax) instead of the real ₹248 total
    // due. The only case where an amount has genuinely already changed hands before this screen
    // is a pay_at_home booking whose COD advance was confirmed paid (paymentStatus flips to
    // 'partially_paid' when that happens — see verifyPaymentWebhook), OR a multi-visit booking
    // whose earlier visits were already collected (booking.multiVisitCollectedAmount) — everything
    // else owes the full finalAmount.
    const codAdvancePaidForCash = (booking.paymentMethod === 'pay_at_home' && booking.paymentStatus === 'partially_paid')
      ? (booking.codAdvanceAmount || 0)
      : 0;
    const priorVisitsPaidForCash = Number(booking.multiVisitCollectedAmount) || 0;
    const amountAlreadyPaid = codAdvancePaidForCash + priorVisitsPaidForCash;
    const netAmountToCollect = Math.max(0, booking.finalAmount - amountAlreadyPaid);

    // Store extra items for proper commission calculation
    if (extraItems && Array.isArray(extraItems) && extraItems.length > 0) {
      // 1. Update workDoneDetails (Frontend display)
      booking.workDoneDetails = {
        ...booking.workDoneDetails,
        items: extraItems.map(item => ({
          title: item.name || item.title,
          qty: Number(item.qty) || Number(item.quantity) || 1,
          price: Number(item.price) || 0
        }))
      };

      // 2. Update extraCharges (Backend calculation)
      booking.extraCharges = extraItems.map(item => ({
        name: item.name || item.title,
        quantity: Number(item.qty) || Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        total: (Number(item.qty) || Number(item.quantity) || 1) * (Number(item.price) || 0)
      }));

      // 3. Update extraChargesTotal
      booking.extraChargesTotal = booking.extraCharges.reduce((sum, item) => sum + item.total, 0);
    }

    // Force mark modified for nested object (just in case)
    if (extraItems) {
      booking.markModified('workDoneDetails');
      booking.markModified('extraCharges');
    }

    // Reset QR payment flag and switch method if switching back to cash
    booking.qrPaymentInitiated = false;
    if (booking.paymentMethod === 'online') {
      booking.paymentMethod = 'cash';
    }

    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const skipCustomerOtp = isAdminNoOtpBooking(booking);
    const otp = booking.paymentOtp || Math.floor(1000 + Math.random() * 9000).toString();
    if (!skipCustomerOtp) {
      booking.customerConfirmationOTP = otp;
      booking.paymentOtp = otp;
    }
    await booking.save();

    // Emit socket event to user with full bill details and OTP
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        finalAmount: booking.finalAmount,
        netAmountToCollect: netAmountToCollect,
        ...(skipCustomerOtp ? {} : {
          customerConfirmationOTP: booking.customerConfirmationOTP,
          paymentOtp: booking.paymentOtp
        }),
        workDoneDetails: booking.workDoneDetails,
        qrPaymentInitiated: false
      });
    }

    // Send Push Notification with OTP
    const { createNotification } = require('../notificationControllers/notificationController');
    await createNotification({
      userId: booking.userId,
      type: 'work_done',
      title: 'Payment Request & Bill Ready',
      message: skipCustomerOtp
        ? `Bill: ₹${booking.finalAmount} (Remaining: ₹${netAmountToCollect}). Please verify bill.`
        : `Bill: ₹${booking.finalAmount} (Remaining: ₹${netAmountToCollect}). OTP: ${otp}. Please verify bill and share OTP to complete payment.`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'work_done',
        bookingId: booking._id.toString(),
        ...(skipCustomerOtp ? {} : { paymentOtp: otp }),
        link: `/user/booking/${booking._id}`
      }
    });

    res.status(200).json({
      success: true,
      message: 'Bill finalized',
      totalAmount: booking.finalAmount,
      netAmountToCollect: netAmountToCollect
    });
  } catch (error) {
    console.error('Initiate cash collection error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Confirm Cash Collection (by Vendor/Worker)
 * Uses VendorBill as the single source of truth for earnings.
 */
exports.confirmCashCollection = async (req, res) => {
  try {
    const { id } = req.params;
    const { otp, amount, extraItems } = req.body;
    const userId = req.user._id;
    const userRole = req.user.role;

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // A revisit uses this familiar OTP screen, but it is completion confirmation only: there is
    // no cash, bill, invoice or customer charge to process.
    if (booking.bookingKind === 'revisit') {
      const role = String(userRole || '').toLowerCase();
      const isAdmin = ['admin', 'super_admin', 'zone_admin', 'city_admin'].includes(role);
      const isAssignedVendor = String(booking.vendorId || '') === String(userId || '');
      const isAssignedWorker = String(booking.workerId || '') === String(userId || '');
      if (!isAdmin && !isAssignedVendor && !isAssignedWorker) {
        return res.status(403).json({ success: false, message: 'You are not assigned to this revisit.' });
      }
      if (booking.status === BOOKING_STATUS.COMPLETED) {
        return res.status(200).json({ success: true, message: 'Revisit is already completed.', data: { bookingId: booking._id, amount: 0 } });
      }
      if (booking.status !== BOOKING_STATUS.WORK_DONE) {
        return res.status(400).json({ success: false, message: `Cannot complete revisit with status: ${booking.status}` });
      }
      const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
      if (!isAdminNoOtpBooking(booking) && (!otp || String(otp) !== String(booking.customerConfirmationOTP || booking.paymentOtp || ''))) {
        return res.status(400).json({ success: false, message: 'Invalid OTP. Please enter the correct revisit completion code.' });
      }

      const completed = await Booking.findOneAndUpdate(
        { _id: booking._id, status: BOOKING_STATUS.WORK_DONE },
        {
          $set: {
            status: BOOKING_STATUS.COMPLETED,
            completedAt: new Date(),
            paymentStatus: PAYMENT_STATUS.SUCCESS,
            paymentMethod: 'revisit',
            finalAmount: 0,
            userPayableAmount: 0,
            totalAmount: 0,
            customerConfirmationOTP: null,
            paymentOtp: null,
            ...(booking.workerId ? { workDoneApprovalStatus: 'approved' } : {})
          }
        },
        { new: true }
      );
      if (!completed) {
        return res.status(409).json({ success: false, message: 'Revisit status changed. Please refresh.' });
      }

      const { processBookingCompletion } = require('../../services/commissionService');
      await processBookingCompletion(completed._id);
      if (completed.vendorId) await Vendor.updateWorkStatus(completed.vendorId);

      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        await createNotification({
          userId: completed.userId,
          type: 'work_completed',
          title: 'Revisit Completed',
          message: `Revisit #${completed.bookingNumber} has been completed successfully. No payment was charged.`,
          relatedId: completed._id,
          relatedType: 'booking',
          pushData: { type: 'work_completed', bookingId: String(completed._id), link: `/user/booking/${completed._id}` }
        });
      } catch (notifyError) {
        console.error('[Revisit] Completion notification failed:', notifyError);
      }
      const io = req.app.get('io');
      if (io) io.to(`user_${completed.userId}`).emit('booking_updated', {
        bookingId: completed._id,
        status: completed.status,
        bookingKind: 'revisit',
        message: 'Revisit completed successfully.'
      });
      return res.status(200).json({
        success: true,
        message: 'Revisit completion verified. No customer payment was collected.',
        data: { bookingId: completed._id, amount: 0 }
      });
    }

    // OTP Verification
    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    const isPlanBenefitNoExtras = booking.paymentMethod === 'plan_benefit' && otp === '0000';
    const skipCustomerOtp = isAdminNoOtpBooking(booking);

    if (!isPlanBenefitNoExtras && !skipCustomerOtp && booking.customerConfirmationOTP && otp && booking.customerConfirmationOTP !== otp) {
      if (process.env.NODE_ENV !== 'development' || otp !== '0000') {
        console.warn(`[ConfirmCash] Invalid OTP attempt for booking ${id}. Expected: ${booking.customerConfirmationOTP}, Received: ${otp}`);
        return res.status(400).json({ success: false, message: 'Invalid OTP. Please enter the correct code shared by the customer.' });
      }
    }

    // Multi-visit: an intermediate visit settles ONLY its own slice and advances to the next
    // visit — it must never fall into the whole-booking completion path below, which would mark
    // the entire booking cashCollected/completed after just one visit of several.
    const visitLifecycleForConfirm = require('../../services/visitLifecycleService');
    if (visitLifecycleForConfirm.isMultiVisitBooking(booking)) {
      const currentVisitForConfirm = await visitLifecycleForConfirm.getCurrentVisit(booking);
      if (currentVisitForConfirm && !visitLifecycleForConfirm.isLastVisit(booking, currentVisitForConfirm)) {
        return confirmIntermediateVisitCollection(booking, currentVisitForConfirm, amount, req, res);
      }
    }

    // --- ATOMIC LOCK AGAINST RACE CONDITIONS ---
    const updateResult = await Booking.updateOne(
      { _id: booking._id, cashCollected: { $ne: true } },
      { $set: { cashCollected: true } }
    );

    if (updateResult.modifiedCount === 0) {
      console.log(`[Race Condition Prevented] Booking ${booking._id} already processed.`);
      return res.status(200).json({
        success: true,
        message: 'Cash collection already confirmed',
        data: { bookingId: booking._id }
      });
    }

    const collectionAmount = amount !== undefined ? Number(amount) : Number(booking.finalAmount);

    // Store extra items in workDoneDetails (for display)
    if (extraItems && Array.isArray(extraItems) && extraItems.length > 0) {
      booking.workDoneDetails = {
        ...booking.workDoneDetails,
        items: extraItems.map(item => ({
          title: item.name || item.title,
          qty: Number(item.qty) || Number(item.quantity) || 1,
          price: Number(item.price) || 0
        }))
      };

      booking.extraCharges = extraItems.map(item => ({
        name: item.name || item.title,
        quantity: Number(item.qty) || Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        total: (Number(item.qty) || Number(item.quantity) || 1) * (Number(item.price) || 0)
      }));

      booking.extraChargesTotal = booking.extraCharges.reduce((sum, item) => sum + item.total, 0);
      booking.markModified('workDoneDetails');
      booking.markModified('extraCharges');
    }

    // Fetch VendorBill (single source of truth for earnings)
    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    // Fold extra items typed in right here at cash-collection time into the REAL bill/payout
    // cascade — the extraCharges/extraChargesTotal write above (and in initiateCashCollection) is
    // display-only and was never added to bill.grandTotal or bill.vendorTotalEarning, so an add-on
    // entered this way used to silently vanish from what the customer was actually charged and
    // what the vendor was actually paid, even though the "Pricing & Settlement" panel listed it as
    // a line item (Grand Total never summed to it — see BookingDetails.jsx admin panel). Settled
    // through the exact same cascade as the "Add Services" screen (vendorBillController.js), via
    // the shared settleServiceLine util, so both add-on paths pay identically. Safe to run
    // unconditionally here (never in initiateCashCollection) — the atomic cashCollected lock a few
    // lines above already guarantees this function's body executes at most once per booking, so
    // there's no risk of double-folding the same items on a retry/resend.
    const hasAddonAlready = bill?.services && bill.services.some(s => s.isOriginal === false);
    if (bill && extraItems && Array.isArray(extraItems) && extraItems.length > 0 && !hasAddonAlready) {
      try {
        const Settings = require('../../models/Settings');
        const { settleServiceLine, pickLevelCommission, foldCommissionIntoMargin } = require('../../utils/vendorBillSettlement');
        const { getVendorTaxPercents } = require('../../services/commissionService');
        const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));

        const settings = await Settings.findOne({ type: 'global' });
        const serviceSplitPct = settings?.servicePayoutPercentage ?? 70;
        const serviceGstPct = settings?.serviceGstPercentage ?? 18;
        const globalPlatformCommPct = settings?.commissionPercentage ?? 0;
        const globalLevelDefaults = {
          l1Commission: settings?.commissionRates?.level1 ?? 10,
          l2Commission: settings?.commissionRates?.level2 ?? 15,
          l3Commission: settings?.commissionRates?.level3 ?? 20
        };
        const vendorDoc = await Vendor.findById(bill.vendorId).select('currentLevel vendorType').lean();
        const vendorCurrentLevel = vendorDoc?.currentLevel || 'L3';
        const globalLevelCommPct = pickLevelCommission(globalLevelDefaults, vendorCurrentLevel, 0);
        const { sgstPct: vendorSgstPct, cgstPct: vendorCgstPct } = getVendorTaxPercents(vendorDoc?.vendorType, settings);

        let addedGrandTotal = 0;
        let addedVendorEarning = 0;

        for (const item of extraItems) {
          const price = Number(item.price) || 0;
          const qty = Number(item.qty) || Number(item.quantity) || 1;
          if (price <= 0) continue;
          const name = item.name || item.title || 'Extra Item';

          const totalInclusive = r2(price * qty);
          const gst = r2(totalInclusive * (serviceGstPct / 100));
          const base = r2(totalInclusive - gst);
          // No catalog link for a plain typed-in item — same flat serviceSplitPct fallback
          // vendorBillController.js uses for a genuinely uncatalogued add-on.
          const itemVendorPayoutBase = r2(base * (serviceSplitPct / 100));

          const settlement = settleServiceLine({
            itemTotal: totalInclusive,
            vendorPayoutBase: itemVendorPayoutBase,
            gstPct: serviceGstPct,
            gstIncluded: true,
            sgstPct: vendorSgstPct,
            cgstPct: vendorCgstPct,
            platformCommPct: globalPlatformCommPct,
            levelCommPct: globalLevelCommPct
          });

          bill.services.push({
            name,
            price: base,
            gstPercentage: serviceGstPct,
            quantity: qty,
            gstAmount: gst,
            total: totalInclusive,
            isOriginal: false,
            vendorPayoutBase: itemVendorPayoutBase,
            vendorEarning: settlement.vendorEarning,
            adminMarginGross: settlement.adminMarginGross
          });

          bill.vendorServiceBase = r2((bill.vendorServiceBase || 0) + base);
          bill.vendorServiceGST = r2((bill.vendorServiceGST || 0) + gst);
          bill.totalServiceBase = r2((bill.totalServiceBase || 0) + base);
          bill.totalGST = r2((bill.totalGST || 0) + gst);
          bill.vendorServiceEarning = r2((bill.vendorServiceEarning || 0) + settlement.vendorEarning);
          bill.vendorServiceSgst = r2((bill.vendorServiceSgst || 0) + settlement.sgstAmount);
          bill.vendorServiceCgst = r2((bill.vendorServiceCgst || 0) + settlement.cgstAmount);
          bill.platformCommissionAmount = r2((bill.platformCommissionAmount || 0) + settlement.platformCommissionAmount);
          bill.levelCommissionAmount = r2((bill.levelCommissionAmount || 0) + settlement.levelCommissionAmount);
          // Bills that already fold commission into admin's margin keep doing so for this line.
          const lineMargin = bill.adminMarginIncludesCommission
            ? foldCommissionIntoMargin(
                { gross: settlement.adminMarginGross, gst: settlement.adminMarginGst, net: settlement.adminMarginNet },
                (settlement.platformCommissionAmount || 0) + (settlement.levelCommissionAmount || 0),
                serviceGstPct, true
              )
            : { gross: settlement.adminMarginGross, gst: settlement.adminMarginGst, net: settlement.adminMarginNet };
          bill.adminMarginGross = r2((bill.adminMarginGross || 0) + lineMargin.gross);
          bill.adminMarginGst = r2((bill.adminMarginGst || 0) + lineMargin.gst);
          bill.adminMarginNet = r2((bill.adminMarginNet || 0) + lineMargin.net);
          bill.totalAddonCharge = r2((bill.totalAddonCharge || 0) + totalInclusive);

          addedGrandTotal = r2(addedGrandTotal + totalInclusive);
          addedVendorEarning = r2(addedVendorEarning + settlement.vendorEarning);
        }

        if (addedGrandTotal > 0) {
          bill.grandTotal = r2((bill.grandTotal || 0) + addedGrandTotal);
          bill.vendorTotalEarning = r2((bill.vendorTotalEarning || 0) + addedVendorEarning);
          bill.companyRevenue = r2(bill.grandTotal - bill.vendorTotalEarning);
          bill.markModified('services');
          await bill.save();
        }
      } catch (foldErr) {
        console.error('[ConfirmCash] Failed to fold extra items into vendor bill:', foldErr);
      }
    }

    let vendorEarning = 0;
    let platformFeeAmount = 0;
    let grandTotal = collectionAmount;
    let transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

    if (bill) {
      grandTotal = Number(bill.grandTotal) || 0;

      // Sync booking fields from bill to ensure data consistency
      booking.basePrice = bill.originalServiceBase;
      booking.tax = bill.originalGST + bill.vendorServiceGST;
      booking.visitingCharges = bill.visitingCharges;
      booking.finalAmount = grossToCustomerPayable(booking, bill.grandTotal);
      booking.userPayableAmount = booking.finalAmount;
    }

    // The bill's vendorTotalEarning was already computed correctly in completeSelfJob (full
    // cascade through vendorPayoutBase, SGST/CGST, level commission, instant share, min-cart
    // charge) — trust it as-is. platformFeeAmount must be measured against grandTotal (what the
    // customer actually paid, including instant fee/min-cart charge), not totalBase (service
    // base + GST only) — using totalBase here previously could and did go negative, since
    // vendorTotalEarning legitimately includes shares of charges that totalBase excludes.
    const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
    const targetEarningBase = bill ? (Number(bill.vendorTotalEarning) || 0) : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
    vendorEarning = parseFloat(targetEarningBase.toFixed(2));
    platformFeeAmount = parseFloat((grandTotal - vendorEarning).toFixed(2));

    // Invoices are still generated for paperwork, using the bill's real figures — never fed back
    // into vendorEarning/platformFeeAmount (invoiceService does its own separate GST extraction
    // on whatever amount it's given, which must never be mistaken for the actual earning split).
    try {
      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');
        await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, vendorEarning, transactionGroupId);
        await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);
        booking.invoiceGenerated = true;
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during confirm cash collection but booking completed:', invoiceErr);
    }

    if (bill) {
      // Mark bill as paid — vendorTotalEarning/companyRevenue are already correct from
      // completeSelfJob and are deliberately left untouched here.
      bill.status = 'paid';
      bill.paidAt = new Date();
      await bill.save();
    }

    // Update Booking — grandTotal (bill.grandTotal when a bill exists, set above) is the correct
    // whole-booking total; collectionAmount is whatever the request sent, which for the final
    // visit of a multi-visit booking is only that visit's own slice. This used to overwrite the
    // correct grandTotal already synced onto booking.finalAmount a few lines above with that
    // partial slice, so the booking's own record — and the "Payment received" push notification
    // below, which reads finalAmount straight off the booking — showed only the last visit's
    // amount instead of the real total the customer paid across every visit.
    // grandTotal is the GROSS figure (bill.grandTotal when a bill exists, else the trusted
    // collectionAmount, which already fell back to booking.finalAmount for the no-bill/no-addon
    // case where it was correctly net already) — only the bill-backed case needs the discount
    // subtraction, so this reuses the same net figure already computed just above when a bill
    // exists, and otherwise trusts grandTotal (collectionAmount) as-is.
    booking.finalAmount = bill ? grossToCustomerPayable(booking, grandTotal) : grandTotal;
    booking.userPayableAmount = booking.finalAmount;
    booking.vendorShare = vendorEarning;
    booking.adminCommission = platformFeeAmount;
    booking.cashCollected = true;
    booking.cashCollectedAt = new Date();
    booking.cashCollectedBy = userRole === 'vendor' ? 'vendor' : 'worker';
    booking.cashCollectorId = userId;

    if (booking.paymentMethod === 'plan_benefit') {
      booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
    } else {
      booking.paymentStatus = PAYMENT_STATUS.COLLECTED_BY_VENDOR;
      booking.paymentMethod = 'cash collected'; // Standardized label
    }

    if (booking.status === 'work_done' || booking.status === 'visited' || booking.status === 'in_progress') {
      booking.status = 'completed';
      booking.completedAt = new Date();
    }

    // Clear OTPs on completion
    booking.paymentOtp = undefined;
    booking.customerConfirmationOTP = undefined;

    // Multi-visit: intermediate visits are diverted to confirmIntermediateVisitCollection above,
    // so reaching here means this was the FINAL visit — close its own BookingVisit record out too
    // (see finalizeLastVisitIfMultiVisit's doc comment for why this was missing before).
    await visitLifecycleForConfirm.finalizeLastVisitIfMultiVisit(booking, vendorEarning, 'cash');

    await booking.save();

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    // Wallet dues/credits and transaction records are centrally processed in processBookingCompletion()
    if (booking.vendorId) {
      await Vendor.updateWorkStatus(booking.vendorId);
    }

    // Record stats in the Daily Earning Tracker
    // Record stats in the Daily Earning Tracker (Async)
    recordBookingEarning({
      date: new Date(),
      totalRevenue: bill ? bill.grandTotal : collectionAmount,
      platformCommission: bill ? (bill.companyRevenue || 0) : (collectionAmount * 0.2),
      vendorEarnings: vendorEarning > 0 ? vendorEarning : (collectionAmount * 0.8),
      totalGST: bill ? (bill.totalGST || 0) : 0,
      totalTDS: 0 // Captured separately during withdrawal
    }).catch(err => console.error('[ConfirmCash] Daily tracker failed:', err));

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: booking.status,
        cashCollected: true,
        message: 'Payment recorded and booking completed!'
      });
    }

    // Push Notification
    const { createNotification } = require('../notificationControllers/notificationController');
    await createNotification({
      userId: booking.userId,
      type: 'payment_received',
      title: 'Payment Received (Cash)',
      message: `Payment of ₹${grandTotal} received in cash. Job Completed. Thanks!`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high'
    });

    res.status(200).json({
      success: true,
      message: 'Cash collection confirmed and recorded in ledger',
      data: {
        bookingId: booking._id,
        amount: grandTotal
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Customer Confirm Payment (Optional flow for user to confirm they paid)
 */
exports.customerConfirmPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    booking.customerConfirmed = true;
    await booking.save();

    res.status(200).json({ success: true, message: 'Payment confirmed by customer' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get Cash Collection Status
 */
/**
 * Verify Online Payment & Complete Job
 * POST /api/bookings/cash/:id/verify-online
 */
exports.verifyOnlinePayment = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.razorpayQrId) {
      return res.status(400).json({ success: false, message: 'No online payment initiated for this booking' });
    }

    // Only allow if status is WORK_DONE or already COMPLETED (idempotency)
    if (booking.status !== BOOKING_STATUS.WORK_DONE && booking.status !== BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({ success: false, message: `Cannot verify payment for booking in ${booking.status} status` });
    }

    // Multi-visit: an intermediate visit's QR only ever covers its own slice — this must settle
    // just that visit and advance to the next one, never complete/close the whole booking the
    // way the block below does (that path is for the final/single visit only).
    const visitLifecycleForVerify = require('../../services/visitLifecycleService');
    if (visitLifecycleForVerify.isMultiVisitBooking(booking)) {
      const currentVisitForVerify = await visitLifecycleForVerify.getCurrentVisit(booking);
      if (currentVisitForVerify && !visitLifecycleForVerify.isLastVisit(booking, currentVisitForVerify)) {
        const qrRes = await getQRCodePayments(booking.razorpayQrId);
        const capturedPayment = qrRes.success && qrRes.payments
          ? qrRes.payments.find(p => p.status === 'captured')
          : null;
        if (!capturedPayment) {
          return res.status(200).json({ success: false, message: 'Payment not yet detected by Razorpay', paymentStatus: 'pending' });
        }
        return confirmIntermediateVisitCollection(booking, currentVisitForVerify, undefined, req, res, false);
      }
    }

    const qrRes = await getQRCodePayments(booking.razorpayQrId);

    if (qrRes.success && qrRes.payments && qrRes.payments.length > 0) {
      const capturedPayment = qrRes.payments.find(p => p.status === 'captured');

      if (capturedPayment) {
        console.log(`[QR Verify] Finalizing booking ${booking.bookingNumber}`);

        // 1. Update Booking
        booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
        booking.paymentMethod = 'Qr online';
        booking.cashCollected = false; // Ensure it's not counted as cash
        booking.razorpayPaymentId = capturedPayment.id;
        booking.paymentId = capturedPayment.id;

        if (booking.status !== BOOKING_STATUS.COMPLETED) {
          booking.status = BOOKING_STATUS.COMPLETED;
          booking.completedAt = new Date();
        }

        // Clear OTPs on completion
        booking.paymentOtp = undefined;
        booking.customerConfirmationOTP = undefined;

        await booking.save();

        // Trigger Commission & Collection System
        const { processBookingCompletion } = require('../../services/commissionService');
        processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

        // 2. Generate Invoices (Dual-Invoice Flow with Safeguards) & Wallet Update
        const VendorBill = require('../../models/VendorBill');
        const bill = await VendorBill.findOne({ bookingId: booking._id });

        let vendorEarning = 0;
        let platformFeeAmount = 0;
        let vendorBaseAmount = 0;
        let transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

        if (bill) {
          // Sync booking fields from bill to ensure data consistency
          booking.basePrice = bill.originalServiceBase;
          booking.tax = bill.originalGST + bill.vendorServiceGST;
          booking.visitingCharges = bill.visitingCharges;
          booking.finalAmount = grossToCustomerPayable(booking, bill.grandTotal);
          booking.userPayableAmount = booking.finalAmount;
        }

        try {
          const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
          let targetEarningBase = bill ? (Number(bill.vendorTotalEarning) || 0) : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
          vendorEarning = parseFloat(targetEarningBase.toFixed(2));
          platformFeeAmount = bill ? (bill.companyRevenue ?? parseFloat((Number(bill.grandTotal || booking.finalAmount) - vendorEarning).toFixed(2))) : parseFloat((totalBase - vendorEarning).toFixed(2));

          if (!booking.invoiceGenerated && booking.vendorId) {
            const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');

            await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, targetEarningBase, transactionGroupId);
            await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);

            // Mark booking as invoice generated
            booking.invoiceGenerated = true;
            await booking.save();
          }
        } catch (invoiceErr) {
          console.error('[INVOICE FLOW ERROR] Invoice generation failed during verify online payment but booking completed:', invoiceErr);
          const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
          vendorEarning = bill ? (Number(bill.vendorTotalEarning) || 0) : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
          platformFeeAmount = bill ? (bill.companyRevenue ?? parseFloat((Number(bill.grandTotal || booking.finalAmount) - vendorEarning).toFixed(2))) : parseFloat((totalBase - vendorEarning).toFixed(2));
        }

        booking.vendorShare = vendorEarning;
        booking.adminCommission = platformFeeAmount;

        if (bill) {
          bill.vendorTotalEarning = vendorEarning;
          bill.companyRevenue = platformFeeAmount;
          bill.status = 'paid';
          bill.paidAt = new Date();
          await bill.save();
        }

        // Wallet credits and transaction records are centrally processed in processBookingCompletion()
        if (booking.vendorId) {
          await Vendor.updateWorkStatus(booking.vendorId);
        }

        // 4. Record Stats (Async)
        recordBookingEarning({
          date: new Date(),
          totalRevenue: Number(bill ? bill.grandTotal : booking.finalAmount) || 0,
          platformCommission: Number(bill ? bill.companyRevenue : (booking.finalAmount * 0.2)) || 0,
          vendorEarnings: Number(vendorEarning) || 0,
          totalGST: Number(bill ? bill.totalGST : 0) || 0,
          totalTDS: 0
        }).catch(err => console.error('[ConfirmCash] Daily tracker failed:', err));

        // 5. Notify & Socket
        const io = req.app.get('io');
        if (io) {
          io.to(`user_${booking.userId}`).emit('booking_updated', {
            bookingId: booking._id,
            status: 'completed',
            paymentStatus: 'success'
          });
          io.to(`vendor_${booking.vendorId}`).emit('booking_updated', {
            bookingId: booking._id,
            status: 'completed'
          });
        }

        return res.status(200).json({
          success: true,
          message: 'Payment verified and job completed',
          status: 'completed'
        });
      }
    }

    return res.status(200).json({
      success: false,
      message: 'Payment not yet detected by Razorpay',
      paymentStatus: 'pending'
    });

  } catch (error) {
    console.error('Verify online payment error:', error);
    res.status(500).json({ success: false, message: 'Verification failed' });
  }
};

/**
 * Manually Confirm Online Payment (For Manual QR Fallback)
 * POST /api/bookings/cash/:id/confirm-manual-online
 */
exports.confirmManualOnlinePayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { otp } = req.body;
    const userId = req.user._id;
    const userRole = req.user.role;

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // OTP Verification (Mandatory for manual confirmation to prevent accidents)
    const { isAdminNoOtpBooking } = require('../../utils/adminNoOtp');
    if (!isAdminNoOtpBooking(booking) && booking.customerConfirmationOTP && otp && booking.customerConfirmationOTP !== otp) {
      if (process.env.NODE_ENV !== 'development' || otp !== '0000') {
        return res.status(400).json({ success: false, message: 'Invalid OTP. Please enter the code sent to the customer.' });
      }
    }

    // prevent race conditions
    if (booking.status === BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({ success: false, message: 'Booking already completed' });
    }

    // Multi-visit: an intermediate visit's manual confirmation only ever covers its own slice —
    // settle just that visit and advance, never complete/close the whole booking as the block
    // below does (that path is for the final/single visit only).
    const visitLifecycleForManual = require('../../services/visitLifecycleService');
    if (visitLifecycleForManual.isMultiVisitBooking(booking)) {
      const currentVisitForManual = await visitLifecycleForManual.getCurrentVisit(booking);
      if (currentVisitForManual && !visitLifecycleForManual.isLastVisit(booking, currentVisitForManual)) {
        return confirmIntermediateVisitCollection(booking, currentVisitForManual, undefined, req, res, false);
      }
    }

    console.log(`[Manual QR Confirm] Finalizing booking ${booking.bookingNumber} manually`);

    // 1. Update Booking
    booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
    booking.paymentMethod = 'Qr online';
    booking.cashCollected = false;
    booking.paymentId = `manual_conf_${Date.now()}`;
    booking.status = BOOKING_STATUS.COMPLETED;
    booking.completedAt = new Date();
    await booking.save();

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    // 2. Generate Invoices (Dual-Invoice Flow with Safeguards) & Wallet Update
    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    let vendorEarning = 0;
    let platformFeeAmount = 0;
    let vendorBaseAmount = 0;
    let transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

    if (bill) {
      // Sync booking fields from bill to ensure data consistency
      booking.basePrice = bill.originalServiceBase;
      booking.tax = bill.originalGST + bill.vendorServiceGST;
      booking.visitingCharges = bill.visitingCharges;
      booking.finalAmount = grossToCustomerPayable(booking, bill.grandTotal);
      booking.userPayableAmount = booking.finalAmount;
    }

    try {
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      let targetEarningBase = bill ? (Number(bill.vendorTotalEarning) || 0) : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      vendorEarning = parseFloat(targetEarningBase.toFixed(2));
      platformFeeAmount = bill ? (bill.companyRevenue ?? parseFloat((Number(bill.grandTotal || booking.finalAmount) - vendorEarning).toFixed(2))) : parseFloat((totalBase - vendorEarning).toFixed(2));

      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');

        await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, targetEarningBase, transactionGroupId);
        await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);

        // Mark booking as invoice generated
        booking.invoiceGenerated = true;
        await booking.save();
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during manual QR confirmation but booking completed:', invoiceErr);
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      vendorEarning = bill ? (Number(bill.vendorTotalEarning) || 0) : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      platformFeeAmount = bill ? (bill.companyRevenue ?? parseFloat((Number(bill.grandTotal || booking.finalAmount) - vendorEarning).toFixed(2))) : parseFloat((totalBase - vendorEarning).toFixed(2));
    }

    booking.vendorShare = vendorEarning;
    booking.adminCommission = platformFeeAmount;

    if (bill) {
      bill.vendorTotalEarning = vendorEarning;
      bill.companyRevenue = platformFeeAmount;
      bill.status = 'paid';
      bill.paidAt = new Date();
      await bill.save();
    }

    // Wallet credits and transaction records are centrally processed in processBookingCompletion()
    if (booking.vendorId) {
      await Vendor.updateWorkStatus(booking.vendorId);
    }

    // 4. Record Stats (Async)
    recordBookingEarning({
      date: new Date(),
      totalRevenue: Number(bill ? bill.grandTotal : booking.finalAmount) || 0,
      platformCommission: Number(bill ? bill.companyRevenue : (booking.finalAmount * 0.2)) || 0,
      vendorEarnings: Number(vendorEarning) || 0,
      totalGST: Number(bill ? bill.totalGST : 0) || 0,
      totalTDS: 0
    }).catch(err => console.error('[ConfirmManual] Daily tracker failed:', err));

    // 5. Notify & Socket
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.userId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: 'completed',
        paymentStatus: 'success'
      });
      io.to(`vendor_${booking.vendorId}`).emit('booking_updated', {
        bookingId: booking._id,
        status: 'completed',
        paymentMethod: 'online'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Payment confirmed manually and job completed',
      status: 'completed'
    });

  } catch (error) {
    console.error('Confirm manual online payment error:', error);
    res.status(500).json({ success: false, message: 'Manual confirmation failed' });
  }
};

/**
 * Get Cash / Payment Status
 * Read-only check for UI
 */
exports.getCashCollectionStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const statusData = {
      bookingId: booking._id,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      paymentMethod: booking.paymentMethod,
      cashCollected: booking.cashCollected || false,
      isPaid: booking.paymentStatus === PAYMENT_STATUS.SUCCESS
    };

    if (booking.razorpayQrId && booking.paymentStatus === PAYMENT_STATUS.PENDING) {
      const qrRes = await getQRCodePayments(booking.razorpayQrId);
      if (qrRes.success && qrRes.payments && qrRes.payments.length > 0) {
        const captured = qrRes.payments.find(p => p.status === 'captured');
        if (captured) {
          statusData.paymentDetected = true;
          statusData.paymentId = captured.id;
        }
      }
    }

    res.status(200).json({
      success: true,
      data: statusData
    });

  } catch (error) {
    console.error('Get status error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch status' });
  }
};
