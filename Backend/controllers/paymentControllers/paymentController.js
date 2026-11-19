const Booking = require('../../models/Booking');
const User = require('../../models/User');
const Settings = require('../../models/Settings');
const Plan = require('../../models/Plan');
const { validationResult } = require('express-validator');
const { PAYMENT_STATUS, BOOKING_STATUS } = require('../../utils/constants');
const { createOrder, verifyPayment, refundPayment } = require('../../services/razorpayService');
const { createNotification } = require('../notificationControllers/notificationController');
const { recordBookingEarning } = require('../../services/earningTrackerService');
const { verifyWebhookSignature, getCapturedPayment, SUPPORTED_PAYMENT_EVENTS } = require('../../utils/razorpayWebhook');

/**
 * Razorpay server-to-server webhook.
 *
 * The webhook signature is different from the Checkout signature verified by
 * verifyPaymentWebhook below: it signs the complete raw HTTP request body with the webhook
 * secret. Once authenticated, this adapter feeds the captured order/payment into the same
 * settlement path used by Checkout, keeping both delivery paths consistent.
 */
const handleRazorpayWebhook = async (req, res) => {
  try {
    const signature = req.get('x-razorpay-signature');
    const settings = await Settings.findOne({ type: 'global' })
      .select('razorpayWebhookSecret')
      .lean();
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || settings?.razorpayWebhookSecret;

    if (!webhookSecret) {
      console.error('[Razorpay Webhook] RAZORPAY_WEBHOOK_SECRET is not configured.');
      return res.status(503).json({ success: false, message: 'Webhook is not configured' });
    }

    if (!verifyWebhookSignature(req.rawBody, signature, webhookSecret)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
    }

    // Unsubscribed/extra event types are valid deliveries and should not be retried.
    if (!SUPPORTED_PAYMENT_EVENTS.has(req.body?.event)) {
      return res.status(200).json({ success: true, ignored: true });
    }

    const payment = getCapturedPayment(req.body);
    if (!payment) {
      return res.status(400).json({ success: false, message: 'Captured payment data is missing' });
    }

    // Reuse the already-established booking settlement implementation. It verifies this second,
    // Checkout-style signature before changing money state; generating it here is safe because
    // the incoming raw payload has already passed the independent webhook-secret check above.
    if (!process.env.RAZORPAY_KEY_SECRET) {
      console.error('[Razorpay Webhook] RAZORPAY_KEY_SECRET is not configured.');
      return res.status(503).json({ success: false, message: 'Payment verification is not configured' });
    }

    // This route currently settles booking orders. Other Razorpay products in the same account
    // keep using their own verified callback flows; acknowledge those events so Razorpay does not
    // retry them for 24 hours or eventually disable the webhook.
    const isBookingOrder = await Booking.exists({ razorpayOrderId: payment.order_id });
    if (!isBookingOrder) {
      return res.status(200).json({ success: true, ignored: true, reason: 'unmanaged_order' });
    }

    const crypto = require('crypto');
    req.body = {
      razorpay_order_id: payment.order_id,
      razorpay_payment_id: payment.id,
      razorpay_signature: crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${payment.order_id}|${payment.id}`)
        .digest('hex')
    };

    return verifyPaymentWebhook(req, res);
  } catch (error) {
    console.error('[Razorpay Webhook] Processing failed:', error);
    return res.status(500).json({ success: false, message: 'Webhook processing failed' });
  }
};

/**
 * Create Razorpay order for booking payment
 */
const createPaymentOrder = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { bookingId, bookingGroupId, paymentMethod } = req.body;

    // A multi-category checkout produces several independent bookings that the customer settles
    // with ONE payment, so the order is raised against the whole group. Everything below then
    // works on a list — a plain single booking is simply a list of one, which keeps the original
    // behaviour bit-for-bit identical.
    const bookings = bookingGroupId
      ? await Booking.find({ bookingGroupId, userId })
      : await Booking.find({ _id: bookingId, userId });

    if (bookings.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // pay-first group: the one payment covers just the bookings waiting for it (a sibling that found
    // no partner, say, is not charged)
    if (bookingGroupId) {
      const waiting = bookings.filter((b) => b.status === BOOKING_STATUS.AWAITING_PAYMENT && !b.vendorId);
      if (waiting.length) { bookings.length = 0; bookings.push(...waiting); }
    }

    if (paymentMethod) {
      for (const b of bookings) {
        b.paymentMethod = paymentMethod;
        await b.save();
      }
    }

    // Per-booking order amount, using exactly the rules a single booking already used:
    // an addon top-up, a COD advance, or the full amount.
    let orderAmount = 0;
    const payableBookings = [];
    for (const booking of bookings) {
      const isAddonPending = (booking.paymentStatus === PAYMENT_STATUS.SUCCESS || booking.paymentStatus === 'completed' || booking.paymentStatus === 'paid') && booking.finalAmount > booking.totalAmount;
      const isSettled = (booking.paymentStatus === PAYMENT_STATUS.SUCCESS || booking.paymentStatus === 'completed') && !isAddonPending;

      if (isSettled) {
        // In a group, an already-paid sibling is skipped rather than failing the whole payment.
        if (bookingGroupId) continue;
        return res.status(400).json({
          success: false,
          message: 'Payment already completed for this booking'
        });
      }

      let amountForBooking = booking.finalAmount;
      if (isAddonPending) {
        amountForBooking = parseFloat((booking.finalAmount - booking.totalAmount).toFixed(2));
      } else if (booking.paymentMethod === 'pay_at_home') {
        amountForBooking = booking.codAdvanceAmount > 0 ? booking.codAdvanceAmount : 0;
      }

      if (amountForBooking > 0) {
        orderAmount = parseFloat((orderAmount + amountForBooking).toFixed(2));
        payableBookings.push(booking);
      }
    }

    if (orderAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'No advance payment is required for this booking'
      });
    }

    const primary = payableBookings[0];
    const receipt = bookingGroupId ? `GRP-${bookingGroupId.slice(-12)}` : primary.bookingNumber;

    // Create Razorpay order
    console.log('Creating Razorpay order with amount:', orderAmount);
    const orderResult = await createOrder(
      orderAmount,
      'INR',
      receipt,
      {
        bookingId: primary._id.toString(),
        bookingGroupId: bookingGroupId || '',
        userId: userId.toString(),
        bookingNumber: primary.bookingNumber
      }
    );

    console.log('Razorpay order result:', orderResult);

    if (!orderResult.success) {
      console.error('Razorpay order creation failed:', orderResult.error);
      return res.status(500).json({
        success: false,
        message: 'Failed to create payment order',
        error: orderResult.error || 'Unknown error'
      });
    }

    // Stamp the SAME order id on every booking this payment settles — that shared id is what
    // lets verifyPaymentWebhook find and settle all of them from one Razorpay callback.
    for (const booking of payableBookings) {
      booking.razorpayOrderId = orderResult.orderId;
      await booking.save();
    }

    res.status(200).json({
      success: true,
      message: 'Payment order created successfully',
      data: {
        orderId: orderResult.orderId,
        amount: orderResult.amount / 100, // Convert back to rupees
        currency: orderResult.currency,
        key: process.env.RAZORPAY_KEY_ID,
        bookingId: primary._id,
        bookingGroupId: bookingGroupId || null,
        bookingCount: payableBookings.length
      }
    });
  } catch (error) {
    console.error('Create payment order error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create payment order. Please try again.',
      error: error.message
    });
  }
};

/**
 * Verify payment (webhook handler)
 */
const verifyPaymentWebhook = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    } = req.body;

    // Verify signature
    const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment signature'
      });
    }

    // Find every booking this order settles. A multi-category checkout pays for its bookings with
    // a single Razorpay order, so the same order id is stamped on all of them (see
    // createPaymentOrder) and one callback has to settle each one individually — each keeps its
    // own status transition, Transaction row, invoice, commission run and notifications. An
    // ordinary single booking is just a list of one, so its behaviour is unchanged.
    const bookings = await Booking.find({ razorpayOrderId: razorpay_order_id });

    if (bookings.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const settleBooking = async (booking) => {
    // Razorpay uses at-least-once delivery, and the browser callback can race the webhook. If
    // this exact payment already reached both the booking and ledger, acknowledge it without
    // creating duplicate transactions, invoices, earnings or notifications.
    const Transaction = require('../../models/Transaction');
    if (booking.razorpayPaymentId === razorpay_payment_id) {
      const existingTransaction = await Transaction.exists({
        bookingId: booking._id,
        referenceId: razorpay_payment_id,
        type: 'payment'
      });
      if (existingTransaction) return { duplicate: true };
    }

    // Update booking payment status
    const isAlreadyPaid = ['success', 'completed', 'paid'].includes((booking.paymentStatus || '').toLowerCase());
    const isAddonPayment = isAlreadyPaid && Number(booking.totalAmount) > 0 && booking.finalAmount > booking.totalAmount;
    const addonAmount = isAddonPayment ? parseFloat((booking.finalAmount - booking.totalAmount).toFixed(2)) : 0;

    if (isAddonPayment) {
      if (booking.paymentMethod === 'pay_at_home') {
        booking.codAdvanceAmount = (booking.codAdvanceAmount || 0) + addonAmount;
        booking.paymentStatus = 'partially_paid';
      } else {
        booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
        booking.paymentMethod = 'online';
      }
    } else {
      if (booking.paymentMethod === 'pay_at_home') {
        booking.paymentStatus = 'partially_paid';
      } else {
        booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
        booking.paymentMethod = 'online';
      }
    }
    booking.razorpayPaymentId = razorpay_payment_id;
    booking.paymentId = razorpay_payment_id;

    // Update booking status based on current state
    const wasAwaitingPayment = booking.status === BOOKING_STATUS.AWAITING_PAYMENT;
    // pay-first: the customer paid before any vendor was involved — now the vendor search starts
    const payFirstSettled = wasAwaitingPayment && !booking.vendorId && !isAddonPayment && booking.paymentMethod !== 'pay_at_home';
    if (payFirstSettled) {
      booking.status = BOOKING_STATUS.SEARCHING;
    } else if (wasAwaitingPayment && booking.paymentMethod === 'pay_at_home') {
      booking.status = BOOKING_STATUS.SEARCHING;
    } else if ([BOOKING_STATUS.PENDING, BOOKING_STATUS.SEARCHING, BOOKING_STATUS.AWAITING_PAYMENT].includes(booking.status)) {
      booking.status = BOOKING_STATUS.CONFIRMED;
    } else if (booking.status === BOOKING_STATUS.WORK_DONE) {
      booking.status = BOOKING_STATUS.COMPLETED;
      booking.completedAt = new Date();
      
      // Free up vendor availability if they were the assigned vendor
      if (booking.vendorId) {
        const Vendor = require('../../models/Vendor');
        await Vendor.findByIdAndUpdate(booking.vendorId, { availability: 'AVAILABLE' });
        await Vendor.updateWorkStatus(booking.vendorId);
      }
    }
    if (booking.finalAmount > booking.totalAmount) {
      booking.totalAmount = booking.finalAmount;
    }
    await booking.save();

    if (payFirstSettled) {
      // the visits createBooking skipped while the booking was waiting for this payment
      try {
        await require('../../services/workflowScheduler').scheduleVisitsForBooking(booking);
      } catch (schedErr) {
        console.error('[Webhook] Visit scheduling after payment failed:', schedErr);
      }
    }

    if ((wasAwaitingPayment && booking.paymentMethod === 'pay_at_home') || payFirstSettled) {
      try {
        const { getScheduler } = require('../../services/bookingScheduler');
        const scheduler = getScheduler();
        if (scheduler) {
          console.log(`[Webhook] Triggering vendor search broadcast for booking ${booking.bookingNumber} after its payment.`);
          await scheduler.broadcastBookingSearch(booking._id.toString());
        }
      } catch (searchErr) {
        console.error('[Webhook] Failed to broadcast booking search after advance payment:', searchErr);
      }
    }

    // Notify vendor & user via socket when online payment is confirmed (including addon payment)
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        if (isAddonPayment && booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            finalAmount: booking.finalAmount,
            totalAmount: booking.totalAmount,
            message: `Addon payment of ₹${addonAmount} received online for booking ${booking.bookingNumber}.`
          });
          io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            finalAmount: booking.finalAmount,
            totalAmount: booking.totalAmount,
            message: `Addon payment of ₹${addonAmount} successful!`
          });
        } else if (wasAwaitingPayment && booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            message: `Payment of ₹${booking.finalAmount} received for booking ${booking.bookingNumber}. You can now start the service.`
          });
          io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            message: 'Payment successful! Your booking is now confirmed.'
          });
        }
      }
    } catch (sockErr) {
      console.error('Socket notification error in verifyPaymentWebhook:', sockErr);
    }

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    // ── Credit Vendor Wallet from VendorBill (single source of truth) ──
    const Vendor = require('../../models/Vendor');
    const VendorBill = require('../../models/VendorBill');

    // User payment transaction
    let paidAmount = booking.paymentMethod === 'pay_at_home' && booking.codAdvanceAmount > 0 
      ? booking.codAdvanceAmount 
      : booking.finalAmount;

    if (isAddonPayment) {
      paidAmount = addonAmount;
    }

    let userCurrentWalletBal = 0;
    try {
      const userDoc = await User.findById(booking.userId).select('wallet');
      userCurrentWalletBal = userDoc?.wallet?.balance || 0;
    } catch (_) {}

    await Transaction.findOneAndUpdate(
      { bookingId: booking._id, referenceId: razorpay_payment_id, type: 'payment' },
      {
        $setOnInsert: {
          userId: booking.userId,
          bookingId: booking._id,
          zoneId: booking.zoneId || null,
          amount: paidAmount,
          type: 'payment',
          paymentMethod: 'razorpay',
          status: 'completed',
          balanceBefore: userCurrentWalletBal,
          balanceAfter: userCurrentWalletBal,
          description: isAddonPayment
            ? `Online addon payment for booking ${booking.bookingNumber}`
            : (booking.paymentMethod === 'pay_at_home'
                ? `COD advance payment for booking ${booking.bookingNumber}`
                : `Online payment for booking ${booking.bookingNumber}`),
          referenceId: razorpay_payment_id,
          referenceType: 'booking_payment'
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Fetch VendorBill (single source of truth for earnings, settled at job completion)
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    try {
      if (bill && bill.status !== 'paid') {
        bill.status = 'paid';
        bill.paidAt = new Date();
        await bill.save();
      }

      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');
        const transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

        const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
        const platformFeeAmount = parseFloat((totalBase * 0.20).toFixed(2));
        const vendorBaseAmount = parseFloat((totalBase - platformFeeAmount).toFixed(2));
        let vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || vendorBaseAmount);

        const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, vendorEarning, transactionGroupId);
        const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, parseFloat((totalBase - vendorEarning).toFixed(2)), transactionGroupId);

        if (vendorInv) {
          vendorEarning = vendorInv.baseAmount;
        }

        // Mark booking as invoice generated
        booking.invoiceGenerated = true;
        await booking.save();

        // Preserve bill.vendorTotalEarning and companyRevenue from VendorBill if already set
        if (bill) {
          if (!bill.vendorTotalEarning) {
            bill.vendorTotalEarning = vendorEarning;
            bill.companyRevenue = platformInv ? platformInv.baseAmount : platformFeeAmount;
          }
          bill.status = 'paid';
          bill.paidAt = new Date();
          await bill.save();
        }

        console.log(`[Payment] Generated invoices for booking ${booking.bookingNumber}`);
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during webhook payment:', invoiceErr);
    }

    // Record stats in the Daily Earning Tracker (Async)
    recordBookingEarning({
      date: new Date(),
      totalRevenue: Number(bill ? bill.grandTotal : booking.finalAmount) || 0,
      platformCommission: Number(bill ? bill.companyRevenue : (booking.finalAmount * 0.2)) || 0,
      vendorEarnings: Number(bill ? bill.vendorTotalEarning : (booking.finalAmount * 0.8)) || 0,
      totalGST: Number(bill ? bill.totalGST : 0) || 0,
      totalTDS: 0 // Tracked in withdrawals
    }).catch(err => console.error('[Payment] Daily tracker failed:', err));

    // Send notification to user
    await createNotification({
      userId: booking.userId,
      type: 'payment_success',
      title: 'Payment Successful',
      message: `Payment of ₹${booking.finalAmount} for booking ${booking.bookingNumber} was successful. Thank you!`,
      relatedId: booking._id,
      relatedType: 'payment',
      priority: 'high'
    });

    // Notify vendor & worker
    let vendorTitle = 'Booking Confirmed';
    let vendorMsg = `Payment received for booking ${booking.bookingNumber}. The service is now confirmed.`;

    if (booking.status === BOOKING_STATUS.COMPLETED) {
      vendorTitle = 'Payment Received (Online)';
      vendorMsg = `User paid ₹${booking.finalAmount} online for booking ${booking.bookingNumber}. Job Completed!`;
    }

    if (booking.vendorId) {
      await createNotification({
        vendorId: booking.vendorId,
        type: 'payment_success',
        title: vendorTitle,
        message: vendorMsg,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high'
      });
    }

    if (booking.workerId) {
      await createNotification({
        workerId: booking.workerId,
        type: 'payment_success',
        title: vendorTitle,
        message: vendorMsg,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high'
      });
    }
    };

    // Settled one at a time so a failure on one booking can't leave the rest of a paid group
    // silently unsettled — the money has already been taken at this point.
    for (const booking of bookings) {
      await settleBooking(booking);
    }

    res.status(200).json({
      success: true,
      message: 'Payment verified successfully',
      data: {
        bookingCount: bookings.length,
        bookingGroupId: bookings[0].bookingGroupId || null
      }
    });
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify payment'
    });
  }
};

/**
 * Process wallet payment
 */
const processWalletPayment = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { bookingId } = req.body;

    // Get user
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Get booking
    const booking = await Booking.findOne({ _id: bookingId, userId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if payment already done
    if (booking.paymentStatus === PAYMENT_STATUS.SUCCESS) {
      return res.status(400).json({
        success: false,
        message: 'Payment already completed for this booking'
      });
    }

    // Check wallet balance
    if (user.wallet.balance < booking.finalAmount) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient wallet balance'
      });
    }

    // Deduct from user wallet
    user.wallet.balance -= booking.finalAmount;
    await user.save();

    const Transaction = require('../../models/Transaction');
    await Transaction.create({
      userId,
      bookingId: booking._id,
      zoneId: booking.zoneId || null,
      amount: booking.finalAmount,
      type: 'debit',
      paymentMethod: 'wallet',
      status: 'completed',
      description: `Wallet payment for booking ${booking.bookingNumber}`,
      balanceAfter: user.wallet.balance
    });

    // Update booking payment status
    booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
    booking.paymentMethod = 'wallet';
    booking.paymentId = `WALLET_${Date.now()}`;

    // Update booking status
    if ([BOOKING_STATUS.PENDING, BOOKING_STATUS.SEARCHING, BOOKING_STATUS.AWAITING_PAYMENT].includes(booking.status)) {
      booking.status = BOOKING_STATUS.CONFIRMED;
    } else if (booking.status === BOOKING_STATUS.WORK_DONE) {
       booking.status = BOOKING_STATUS.COMPLETED;
       booking.completedAt = new Date();
       
       // Free up vendor availability if they were the assigned vendor
        if (booking.vendorId) {
         const Vendor = require('../../models/Vendor');
         await Vendor.findByIdAndUpdate(booking.vendorId, { availability: 'AVAILABLE' });
         await Vendor.updateWorkStatus(booking.vendorId);
       }
     }

    if (booking.finalAmount > booking.totalAmount) {
      booking.totalAmount = booking.finalAmount;
    }
    await booking.save();

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    // ── Credit Vendor Wallet and Generate Invoices (Dual-Invoice Flow with Safeguards) ──
    const Vendor = require('../../models/Vendor');
    const VendorBill = require('../../models/VendorBill');

    const bill = await VendorBill.findOne({ bookingId: booking._id });

    try {
      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');
        const transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

        const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
        const platformFeeAmount = parseFloat((totalBase * 0.20).toFixed(2));
        const vendorBaseAmount = parseFloat((totalBase - platformFeeAmount).toFixed(2));
        let vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || vendorBaseAmount);

        const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, vendorEarning, transactionGroupId);
        const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, parseFloat((totalBase - vendorEarning).toFixed(2)), transactionGroupId);

        if (vendorInv) {
          vendorEarning = vendorInv.baseAmount;
        }

        // Mark booking as invoice generated
        booking.invoiceGenerated = true;
        await booking.save();

        // Wallet credits and transaction entries are centrally managed in processBookingCompletion()

        // Preserve bill.vendorTotalEarning and companyRevenue from VendorBill if already set
        if (bill) {
          if (!bill.vendorTotalEarning) {
            bill.vendorTotalEarning = vendorEarning;
            bill.companyRevenue = platformInv ? platformInv.baseAmount : platformFeeAmount;
          }
          bill.status = 'paid';
          bill.paidAt = new Date();
          await bill.save();
        }

        console.log(`[Wallet Payment] Invoices generated for booking ${booking.bookingNumber}.`);
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during wallet payment but booking completed:', invoiceErr);
    }

    // Record stats in the Daily Earning Tracker (Async)
    recordBookingEarning({
      date: new Date(),
      totalRevenue: Number(bill ? bill.grandTotal : booking.finalAmount) || 0,
      platformCommission: Number(bill ? bill.companyRevenue : (booking.finalAmount * 0.2)) || 0,
      vendorEarnings: Number(bill ? bill.vendorTotalEarning : (booking.finalAmount * 0.8)) || 0,
      totalGST: Number(bill ? bill.totalGST : 0) || 0,
      totalTDS: 0 // Tracked in withdrawals
    }).catch(err => console.error('[Wallet Payment] Daily tracker failed:', err));

    // Send notification to user
    await createNotification({
      userId,
      type: 'payment_success',
      title: 'Payment Successful',
      message: `Payment of ₹${booking.finalAmount} for booking ${booking.bookingNumber} was successful.`,
      relatedId: booking._id,
      relatedType: 'payment',
      priority: 'high'
    });

    // Notify vendor & worker
    let vendorTitle = 'Booking Confirmed';
    let vendorMsg = `Payment received for booking ${booking.bookingNumber}. The service is now confirmed.`;

    if (booking.status === BOOKING_STATUS.COMPLETED) {
      vendorTitle = 'Payment Received (Wallet)';
      vendorMsg = `User paid ₹${booking.finalAmount} via wallet for booking ${booking.bookingNumber}. Job Completed!`;
    }

    if (booking.vendorId) {
      await createNotification({
        vendorId: booking.vendorId,
        type: 'payment_success',
        title: vendorTitle,
        message: vendorMsg,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high'
      });
    }

    if (booking.workerId) {
      await createNotification({
        workerId: booking.workerId,
        type: 'payment_success',
        title: vendorTitle,
        message: vendorMsg,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Payment processed successfully',
      data: {
        bookingId: booking._id,
        amount: booking.finalAmount,
        remainingBalance: user.wallet.balance
      }
    });
  } catch (error) {
    console.error('Process wallet payment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to process payment. Please try again.'
    });
  }
};

/**
 * Process refund
 */
const processRefund = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { bookingId } = req.body;
    const { amount } = req.body; // Optional: partial refund

    // Get booking
    const booking = await Booking.findById(bookingId);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if payment was successful
    if (booking.paymentStatus !== PAYMENT_STATUS.SUCCESS) {
      return res.status(400).json({
        success: false,
        message: 'Payment not completed for this booking'
      });
    }

    // Process refund based on payment method
    if (booking.paymentMethod === 'razorpay' && booking.razorpayPaymentId) {
      // Razorpay refund
      const refundResult = await refundPayment(
        booking.razorpayPaymentId,
        amount || booking.finalAmount,
        {
          bookingId: booking._id.toString(),
          reason: 'Booking cancellation'
        }
      );

      if (!refundResult.success) {
        return res.status(500).json({
          success: false,
          message: 'Failed to process refund'
        });
      }

      // Update booking payment status
      booking.paymentStatus = PAYMENT_STATUS.REFUNDED;
    } else if (booking.paymentMethod === 'wallet') {
      // Wallet refund - add back to user wallet
      const user = await User.findById(booking.userId);
      if (user) {
        user.wallet.balance += (amount || booking.finalAmount);
        await user.save();
      }

      // Update booking payment status
      booking.paymentStatus = PAYMENT_STATUS.REFUNDED;
    } else {
      return res.status(400).json({
        success: false,
        message: 'Refund not supported for this payment method'
      });
    }

    await booking.save();

    res.status(200).json({
      success: true,
      message: 'Refund processed successfully',
      data: {
        bookingId: booking._id,
        refundAmount: amount || booking.finalAmount
      }
    });
  } catch (error) {
    console.error('Process refund error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to process refund. Please try again.'
    });
  }
};

/**
 * Get payment history
 */
const getPaymentHistory = async (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 10 } = req.query;

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get bookings with successful payments
    const bookings = await Booking.find({
      userId,
      paymentStatus: PAYMENT_STATUS.SUCCESS
    })
      .populate('serviceId', 'title iconUrl')
      .populate('vendorId', 'name businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count
    const total = await Booking.countDocuments({
      userId,
      paymentStatus: PAYMENT_STATUS.SUCCESS
    });

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get payment history error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payment history. Please try again.'
    });
  }
};

/**
 * Confirm Pay at Home option
 */
const confirmPayAtHome = async (req, res) => {
  try {
    const userId = req.user.id;
    const { bookingId, bookingGroupId } = req.body;

    // One "pay at home" confirmation can cover every booking of a multi-category checkout; a
    // single booking is a list of one, so the original behaviour is unchanged.
    const bookings = bookingGroupId
      ? await Booking.find({ bookingGroupId, userId })
      : await Booking.find({ _id: bookingId, userId });

    if (bookings.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const confirmOne = async (booking) => {
    if (booking.paymentStatus === PAYMENT_STATUS.SUCCESS) {
      // In a group, an already-settled sibling is skipped rather than failing the whole call.
      if (bookingGroupId) return;
      throw Object.assign(new Error('Payment already completed for this booking'), { statusCode: 400 });
    }

    const isWorkDone = booking.status === BOOKING_STATUS.WORK_DONE;

    // Update booking status — NO earnings set (VendorBill handles that later)
    booking.paymentMethod = 'pay_at_home';
    booking.paymentStatus = PAYMENT_STATUS.PENDING;
    if (!isWorkDone) {
      booking.status = BOOKING_STATUS.CONFIRMED;
    }

    await booking.save();

    // Notify Vendor that booking is confirmed
    await createNotification({
      vendorId: booking.vendorId,
      type: isWorkDone ? 'cash_requested' : 'booking_confirmed',
      title: isWorkDone ? 'Cash Collection Requested' : 'Booking Confirmed (Pay at Home)',
      message: isWorkDone 
        ? `User wants to pay ₹${booking.finalAmount} by cash. Please collect and confirm receipt.` 
        : `Booking ${booking.bookingNumber} has been confirmed. Payment method: Pay at Home.`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    // Also emit socket event to vendor for real-time UI update
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io && booking.vendorId) {
        io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          paymentMethod: booking.paymentMethod,
          message: isWorkDone ? 'User requested to pay by cash.' : 'User confirmed pay at home.'
        });
      }
    } catch (sockErr) {
      console.error('Socket emission error:', sockErr);
    }
    };

    for (const booking of bookings) {
      await confirmOne(booking);
    }

    res.status(200).json({
      success: true,
      message: 'Booking confirmed with Pay at Home option',
      data: bookings.length === 1 ? bookings[0] : bookings
    });
  } catch (error) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Confirm Pay at Home error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to confirm booking. Please try again.'
    });
  }
};

const calculateUpgradeAmount = (currentPlan, newPlanPrice) => {
  if (!currentPlan || !currentPlan.isActive) return { amount: newPlanPrice, credit: 0 };

  const now = new Date();
  const expiry = new Date(currentPlan.expiry);

  if (expiry <= now) return { amount: newPlanPrice, credit: 0 };

  const totalDuration = 30 * 24 * 60 * 60 * 1000;
  const remainingTime = expiry.getTime() - now.getTime();

  let remainingRatio = remainingTime / totalDuration;
  if (remainingRatio > 1) remainingRatio = 1;
  if (remainingRatio < 0) remainingRatio = 0;

  const credit = Math.floor((currentPlan.price || 0) * remainingRatio);

  if (credit <= 0) return { amount: newPlanPrice, credit: 0 };

  let finalAmount = newPlanPrice - credit;
  if (finalAmount < 0) finalAmount = 0;

  return { amount: Math.ceil(finalAmount), credit };
};

const getUpgradeDetails = async (req, res) => {
  try {
    const { planId } = req.query;
    if (!planId) return res.status(400).json({ success: false, message: 'Plan ID required' });

    const newPlan = await Plan.findById(planId);
    if (!newPlan) return res.status(404).json({ success: false, message: 'Plan not found' });

    const user = await User.findById(req.user.id);
    const { amount, credit } = calculateUpgradeAmount(user.plans, newPlan.price);

    res.status(200).json({
      success: true,
      data: {
        originalPrice: newPlan.price,
        credit,
        finalAmount: amount
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};






const createPlanOrder = async (req, res) => {
  try {
    const { planId } = req.body;
    const plan = await Plan.findById(planId);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found' });

    const user = await User.findById(req.user.id);

    // Calculate dynamic pricing
    const { amount } = calculateUpgradeAmount(user.plans, plan.price);

    // Add 18% Tax
    const amountWithTax = Math.ceil(amount * 1.18);

    const orderResult = await createOrder(
      amountWithTax,
      'INR',
      `PLAN_${Date.now()}`,
      { type: 'plan', planId, userId: req.user.id }
    );
    if (!orderResult.success) {
      return res.status(500).json({ success: false, message: 'Order creation failed' });
    }

    res.status(200).json({
      success: true,
      data: {
        orderId: orderResult.orderId,
        amount: orderResult.amount / 100,
        key: process.env.RAZORPAY_KEY_ID
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

const verifyPlanPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId } = req.body;

    // Import verifyPayment if needed, but it's destructured at top
    const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);
    if (!isValid) return res.status(400).json({ success: false, message: 'Invalid signature' });

    const plan = await Plan.findById(planId);
    const user = await User.findById(req.user.id);

    const validityDays = plan.validityDays || 30;
    user.plans = {
      isActive: true,
      name: plan.name,
      expiry: new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000),
      price: plan.price
    };

    await user.save();

    res.status(200).json({ success: true, message: 'Plan activated' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Penalty: a customer with a pending penalty pays it first, then can book ──
const getPenalty = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('wallet.penalty');
    res.json({ success: true, penalty: Math.max(0, Number(user?.wallet?.penalty) || 0) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load the penalty' });
  }
};

const createPenaltyOrder = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('wallet.penalty penaltyOrder');
    const penalty = Math.round(Math.max(0, Number(user?.wallet?.penalty) || 0) * 100) / 100;
    if (penalty <= 0) return res.status(400).json({ success: false, message: 'You have no pending penalty.' });

    const orderResult = await createOrder(penalty, 'INR', `PEN_${Date.now()}`.slice(0, 40), { type: 'penalty', userId: String(req.user.id) });
    if (!orderResult.success) return res.status(500).json({ success: false, message: 'Could not start the payment. Please try again.' });

    await User.updateOne({ _id: req.user.id }, { $set: { 'wallet.penaltyOrder': { orderId: orderResult.orderId, amount: penalty } } });
    res.json({ success: true, data: { orderId: orderResult.orderId, amount: penalty, key: process.env.RAZORPAY_KEY_ID } });
  } catch (error) {
    console.error('[Penalty] create order failed:', error);
    res.status(500).json({ success: false, message: 'Could not start the payment. Please try again.' });
  }
};

const verifyPenaltyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      return res.status(400).json({ success: false, message: 'Payment could not be verified.' });
    }
    // Claim the order atomically so a double callback clears the penalty once only.
    const claimed = await User.findOneAndUpdate(
      { _id: req.user.id, 'wallet.penaltyOrder.orderId': razorpay_order_id },
      { $set: { 'wallet.penaltyOrder': { orderId: '', amount: 0 } } },
      { new: false }
    ).select('wallet.penalty wallet.penaltyOrder');
    if (!claimed) {
      const now = await User.findById(req.user.id).select('wallet.penalty');
      return res.json({ success: true, message: 'Penalty already settled.', penalty: Math.max(0, Number(now?.wallet?.penalty) || 0) });
    }
    const paid = Math.min(Number(claimed.wallet?.penaltyOrder?.amount) || 0, Number(claimed.wallet?.penalty) || 0);
    const after = await User.findOneAndUpdate({ _id: req.user.id }, { $inc: { 'wallet.penalty': -paid } }, { new: true }).select('wallet.penalty');
    if ((after?.wallet?.penalty || 0) < 0.005) await User.updateOne({ _id: req.user.id }, { $set: { 'wallet.penalty': 0 } });

    try {
      const Transaction = require('../../models/Transaction');
      await Transaction.create({
        userId: req.user.id, type: 'penalty', amount: paid, status: 'completed', paymentMethod: 'razorpay',
        description: 'Penalty paid by the customer',
        metadata: { type: 'penalty_payment', razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id }
      });
    } catch (txErr) {
      console.error('[Penalty] could not record the transaction:', txErr.message);
    }
    res.json({ success: true, message: 'Penalty paid. You can book now.', penalty: Math.max(0, Number(after?.wallet?.penalty) || 0) });
  } catch (error) {
    console.error('[Penalty] verify failed:', error);
    res.status(500).json({ success: false, message: 'Could not confirm the payment.' });
  }
};

const getBookingInvoices = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const Invoice = require('../../models/Invoice');
    const invoices = await Invoice.find({ bookingId })
      .populate('vendorId', 'name businessName phone address')
      .populate('customerId', 'name email phone');

    res.status(200).json({
      success: true,
      invoices
    });
  } catch (error) {
    console.error('Error fetching booking invoices:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch invoices'
    });
  }
};

/**
 * Confirm Cash Collection by Vendor
 */
const confirmCashCollection = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { bookingId } = req.body;

    const booking = await Booking.findOne({ _id: bookingId, vendorId });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.status !== BOOKING_STATUS.WORK_DONE) {
      return res.status(400).json({ success: false, message: 'Booking is not in work_done state' });
    }

    if (booking.paymentStatus === PAYMENT_STATUS.SUCCESS) {
      return res.status(400).json({ success: false, message: 'Payment already completed' });
    }

    // Mark as completed
    booking.paymentMethod = 'cash';
    booking.paymentStatus = PAYMENT_STATUS.SUCCESS;
    booking.status = BOOKING_STATUS.COMPLETED;
    booking.completedAt = new Date();

    const Vendor = require('../../models/Vendor');
    await Vendor.findByIdAndUpdate(booking.vendorId, { availability: 'AVAILABLE' });
    await Vendor.updateWorkStatus(booking.vendorId);

    await booking.save();

    // Trigger Commission & Collection System
    const { processBookingCompletion } = require('../../services/commissionService');
    processBookingCompletion(booking._id).catch(err => console.error('[CommissionService] Background trigger failed:', err));

    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });
    const Transaction = require('../../models/Transaction');

    try {
      if (!booking.invoiceGenerated && booking.vendorId) {
        const { generateVendorInvoice, generatePlatformInvoice } = require('../../services/invoiceService');
        const transactionGroupId = `TXN-GRP-${booking.bookingNumber || booking._id}`;

        const totalBase = bill ? (bill.totalServiceBase + bill.totalPartsBase) : (booking.basePrice || (booking.finalAmount / 1.18));
        const platformFeeAmount = parseFloat((totalBase * 0.20).toFixed(2));
        const vendorBaseAmount = parseFloat((totalBase - platformFeeAmount).toFixed(2));
        let vendorEarning = bill ? bill.vendorTotalEarning : (booking.vendorShare || vendorBaseAmount);

        const vendorInv = await generateVendorInvoice(booking._id, booking.vendorId, booking.userId, vendorEarning, transactionGroupId);
        const platformInv = await generatePlatformInvoice(booking._id, booking.vendorId, booking.userId, parseFloat((totalBase - vendorEarning).toFixed(2)), transactionGroupId);

        if (vendorInv) {
          vendorEarning = vendorInv.baseAmount;
        }

        booking.invoiceGenerated = true;
        await booking.save();

        // Wallet dues/credits and transaction entries are centrally managed in processBookingCompletion()

        if (bill) {
          bill.vendorTotalEarning = vendorEarning;
          bill.companyRevenue = platformInv ? platformInv.baseAmount : platformFeeAmount;
          bill.status = 'paid';
          bill.paidAt = new Date();
          await bill.save();
        }
      }
    } catch (invoiceErr) {
      console.error('[INVOICE FLOW ERROR] Invoice generation failed during cash collection:', invoiceErr);
    }

    const { createNotification } = require('../notificationControllers/notificationController');

    // Notify user
    await createNotification({
      userId: booking.userId,
      type: 'payment_success',
      title: 'Payment Successful (Cash)',
      message: `Your cash payment of ₹${booking.finalAmount} was successfully collected. Booking completed!`,
      relatedId: booking._id,
      relatedType: 'booking'
    });

    // Notify via Socket
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          message: 'Cash payment confirmed! Job completed.'
        });
      }
    } catch (sockErr) {
      console.error('Socket emission error:', sockErr);
    }

    res.status(200).json({ success: true, message: 'Cash collection confirmed successfully.' });
  } catch (error) {
    console.error('Confirm cash collection error:', error);
    res.status(500).json({ success: false, message: 'Failed to confirm cash collection' });
  }
};

module.exports = {
  createPaymentOrder,
  verifyPaymentWebhook,
  handleRazorpayWebhook,
  processWalletPayment,
  processRefund,
  getPaymentHistory,
  confirmPayAtHome,
  confirmCashCollection,
  createPlanOrder,
  verifyPlanPayment,
  getUpgradeDetails,
  getBookingInvoices,
  getPenalty,
  createPenaltyOrder,
  verifyPenaltyPayment
};

