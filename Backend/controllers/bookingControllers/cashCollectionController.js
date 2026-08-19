const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');
const Transaction = require('../../models/Transaction');
const { PAYMENT_STATUS, BOOKING_STATUS } = require('../../utils/constants');
const { recordBookingEarning } = require('../../services/earningTrackerService');
const { createQRCode, getQRCodePayments } = require('../../services/razorpayService');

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

    // Optional: Update final total and extra items if provided during initiation
    const { totalAmount, extraItems } = req.body;
    if (totalAmount !== undefined && !isNaN(parseFloat(totalAmount))) {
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
    // 'partially_paid' when that happens — see verifyPaymentWebhook) — everything else owes the
    // full finalAmount.
    const amountAlreadyPaid = (booking.paymentMethod === 'pay_at_home' && booking.paymentStatus === 'partially_paid')
      ? (booking.codAdvanceAmount || 0)
      : 0;
    const netAmountToCollect = Math.max(0, booking.finalAmount - amountAlreadyPaid);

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

    // Optional: Update final total and extra items if provided during initiation
    const { totalAmount, extraItems } = req.body;
    if (totalAmount !== undefined) {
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
    // 'partially_paid' when that happens — see verifyPaymentWebhook) — everything else owes the
    // full finalAmount.
    const amountAlreadyPaid = (booking.paymentMethod === 'pay_at_home' && booking.paymentStatus === 'partially_paid')
      ? (booking.codAdvanceAmount || 0)
      : 0;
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

    let vendorEarning = 0;
    let platformFeeAmount = 0;
    let vendorBaseAmount = 0;
    let grandTotal = collectionAmount;
    let transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

    if (bill) {
      grandTotal = Number(bill.grandTotal) || 0;

      // Sync booking fields from bill to ensure data consistency
      booking.basePrice = bill.originalServiceBase;
      booking.tax = bill.originalGST + bill.vendorServiceGST + bill.partsGST;
      booking.visitingCharges = bill.visitingCharges;
      booking.finalAmount = bill.grandTotal;
      booking.userPayableAmount = bill.grandTotal;
    }

    try {
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      let targetEarningBase = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      platformFeeAmount = parseFloat((totalBase - targetEarningBase).toFixed(2));

      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');

        const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, targetEarningBase, transactionGroupId);
        const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);

        vendorEarning = vendorInv ? vendorInv.baseAmount : targetEarningBase;

        // Mark booking as invoice generated
        booking.invoiceGenerated = true;
      } else {
        vendorEarning = targetEarningBase;
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during confirm cash collection but booking completed:', invoiceErr);
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      platformFeeAmount = parseFloat((totalBase - vendorEarning).toFixed(2));
    }

    if (bill) {
      // Mark bill as paid
      bill.vendorTotalEarning = vendorEarning;
      bill.companyRevenue = platformFeeAmount;
      bill.status = 'paid';
      bill.paidAt = new Date();
      await bill.save();
    }

    // Update Booking
    booking.finalAmount = collectionAmount;
    booking.userPayableAmount = collectionAmount;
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
          booking.tax = bill.originalGST + bill.vendorServiceGST + bill.partsGST;
          booking.visitingCharges = bill.visitingCharges;
          booking.finalAmount = bill.grandTotal;
          booking.userPayableAmount = bill.grandTotal;
        }

        try {
          const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
          let targetEarningBase = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
          platformFeeAmount = parseFloat((totalBase - targetEarningBase).toFixed(2));

          if (!booking.invoiceGenerated && booking.vendorId) {
            const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');

            const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, targetEarningBase, transactionGroupId);
            const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);

            vendorEarning = vendorInv ? vendorInv.baseAmount : targetEarningBase;

            // Mark booking as invoice generated
            booking.invoiceGenerated = true;
            await booking.save();
          } else {
            vendorEarning = targetEarningBase;
          }
        } catch (invoiceErr) {
          console.error('[INVOICE FLOW ERROR] Invoice generation failed during verify online payment but booking completed:', invoiceErr);
          const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
          vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
          platformFeeAmount = parseFloat((totalBase - vendorEarning).toFixed(2));
        }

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
      booking.tax = bill.originalGST + bill.vendorServiceGST + bill.partsGST;
      booking.visitingCharges = bill.visitingCharges;
      booking.finalAmount = bill.grandTotal;
      booking.userPayableAmount = bill.grandTotal;
    }

    try {
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      let targetEarningBase = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      platformFeeAmount = parseFloat((totalBase - targetEarningBase).toFixed(2));

      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');

        const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, targetEarningBase, transactionGroupId);
        const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, platformFeeAmount, transactionGroupId);

        vendorEarning = vendorInv ? vendorInv.baseAmount : targetEarningBase;

        // Mark booking as invoice generated
        booking.invoiceGenerated = true;
        await booking.save();
      } else {
        vendorEarning = targetEarningBase;
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during manual QR confirmation but booking completed:', invoiceErr);
      const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
      vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || parseFloat((totalBase * 0.8).toFixed(2)));
      platformFeeAmount = parseFloat((totalBase - vendorEarning).toFixed(2));
    }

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
