const Booking = require('../../models/Booking');
const Zone = require('../../models/Zone');
const { validationResult } = require('express-validator');
const { BOOKING_STATUS } = require('../../utils/constants');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');

/**
 * Get all bookings with filters and search
 */
const getAllBookings = async (req, res) => {
  try {
    const {
      status,
      paymentStatus,
      userId,
      vendorId,
      workerId,
      serviceType,
      startDate,
      endDate,
      search,
      manual,
      page = 1,
      limit = 20
    } = req.query;

    // Build query
    const query = {};

    if (manual === 'true') {
      // Active queue only: pending_admin or sent-to-vendor (requested + assignedByAdmin)
      query.$or = [
        { status: 'pending_admin' },
        { status: 'requested', assignedByAdmin: true }
      ];
    } else if (manual === 'all') {
      // All bookings that ever went through admin assignment flow
      query.$or = [
        { status: 'pending_admin' },
        { status: 'no_vendors' },       // pending_admin cancelled by admin
        { assignedByAdmin: true }       // manually assigned by admin (any status)
      ];

    } else if (status) {
      // Booking status is stored lowercase snake_case everywhere (see utils/constants.js
      // BOOKING_STATUS). Normalise the incoming value and match exactly, so this can use the
      // `status` index — the previous case-insensitive $regex forced a collection scan and
      // existed only to paper over callers sending 'CANCELLED' instead of 'cancelled'.
      query.status = String(status).trim().toLowerCase().replace(/\s+/g, '_');
    }

    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (userId) query.userId = userId;
    if (vendorId) query.vendorId = vendorId;
    if (workerId) query.workerId = workerId;

    // Filter by the kind of service booked (Service.serviceType: minute_base, package_base, ...).
    // Booking only stores the serviceId, so resolve the matching services first. Normal-service and
    // package bookings share 'package_base' (a Normal template service is stored as package_base).
    if (serviceType) {
      const Service = require('../../models/Service');
      const ids = await Service.find({ serviceType: String(serviceType) }).distinct('_id');
      query.serviceId = { $in: ids };
    }

    if (startDate || endDate) {
      query.scheduledDate = {};
      if (startDate) query.scheduledDate.$gte = new Date(startDate);
      if (endDate) query.scheduledDate.$lte = new Date(endDate);
    }

    // Search by booking number or service name.
    // Pushed into $and rather than assigned to query.$or: the `manual` branches above already
    // set a top-level $or, and assigning here would silently replace it — turning a filtered
    // manual-assignment queue into a search across every booking.
    if (search) {
      query.$and = (query.$and || []).concat([{
        $or: [
          { bookingNumber: { $regex: search, $options: 'i' } },
          { serviceName: { $regex: search, $options: 'i' } }
        ]
      }]);
    }

    // Zone scoping — this admin-facing manual-assign queue had zero zone filtering before,
    // so every admin saw every zone's bookings. Super Admin gets {} (no restriction).
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    if (Object.keys(zoneFilter).length > 0) {
      query.$and = (query.$and || []).concat([zoneFilter]);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Exclude heavy Base64 image fields that bloat document size (workPhotos/reachedPhotos
    // can be 1MB+ each). The admin list view doesn't need photo data.
    const heavyFieldsExclusion = '-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails';

    // Run bookings fetch and count in parallel for faster response
    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .select(heavyFieldsExclusion)
        .populate('userId', 'name phone email')
        .populate('vendorId', 'name businessName phone')
        .populate('serviceId', 'title iconUrl serviceType')
        .populate('categoryId', 'title slug')
        .populate('zoneId', 'name city')
        .populate('workerId', 'name phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Booking.countDocuments(query)
    ]);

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
    console.error('Get all bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings. Please try again.'
    });
  }
};

/**
 * Get booking details by ID
 */
const getBookingById = async (req, res) => {
  try {
    const { id } = req.params;

    const booking = await Booking.findById(id)
      .populate('userId', 'name phone email addresses')
      .populate('vendorId', 'name businessName phone email address')
      .populate({
        path: 'serviceId',
        select: 'title description iconUrl images categoryId subCategoryId category subCategory visitingCharges basePrice tax serviceType',
        populate: [
          { path: 'subCategoryId', select: 'title name' },
          { path: 'categoryId', select: 'title name' }
        ]
      })
      .populate('categoryId', 'title name slug')
      .populate('subCategoryId', 'title name')
      .populate('workerId', 'name phone rating totalJobs completedJobs')
      .populate('vendorBillId')
      .populate('zoneId', 'name city state coordinates isActive');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const bObj = booking.toObject();

    // If zoneId was not populated or missing on booking, resolve it
    if (!bObj.zoneId) {
      if (booking.zoneId) {
        bObj.zoneId = await Zone.findById(booking.zoneId).select('name city state coordinates isActive').lean();
      } else if (bObj.address?.lat && bObj.address?.lng) {
        try {
          const { findZoneByLocation } = require('../../services/zoneService');
          const matchedZone = await findZoneByLocation(parseFloat(bObj.address.lat), parseFloat(bObj.address.lng));
          if (matchedZone) {
            bObj.zoneId = matchedZone;
            Booking.updateOne({ _id: bObj._id }, { $set: { zoneId: matchedZone._id } }).exec().catch(() => {});
          }
        } catch (e) {
          console.warn('Could not resolve zone for booking:', e);
        }
      }
    }

    // 1. Fill missing tax and visiting charges if 0
    if (!bObj.visitingCharges && bObj.serviceId?.visitingCharges) {
      bObj.visitingCharges = bObj.serviceId.visitingCharges;
    }
    // Only estimate tax as 18% of base when the booking's own numbers don't already add up to
    // finalAmount without it — a genuinely tax-free booking (e.g. one entirely covered by
    // basePrice + minCartServiceCharge + instantMarkupCharged, as most current bookings are)
    // has tax correctly stored as 0, and blindly fabricating an 18% line on top of that made the
    // admin breakdown's line items never sum to the Grand Total. This only kicks in for older
    // bookings where tax genuinely wasn't recorded and finalAmount reflects it was charged.
    //
    // extraChargesTotal (vendor-added extras/add-ons via the Vendor Bill, e.g. "Regular switch"
    // added on-site) was missing from knownComponents — any booking with an add-on always failed
    // this reconciliation for a completely unrelated reason (the add-on, not missing tax), which
    // fabricated a fake "GST Tax" line (~18% of basePrice) that had nothing to do with the real
    // gap. Real GST on an add-on already lives inside the VendorBill's own totals, not here.
    // 2. Fetch VendorBill if available for single source of truth
    const VendorBill = require('../../models/VendorBill');
    const bill = bObj.vendorBillId || (await VendorBill.findOne({ bookingId: bObj._id }).lean());

    if (bill) {
      bObj.adminCommission = bill.companyRevenue !== undefined ? bill.companyRevenue : bObj.adminCommission;
      bObj.vendorShare = bill.vendorTotalEarning !== undefined ? bill.vendorTotalEarning : bObj.vendorShare;
      bObj.vendorEarnings = bObj.vendorShare;
      bObj.vendorBill = bill;
      if (bill.grandTotal > 0) {
        const priorReductions = (Number(bObj.promoDiscountAmount) || 0) + (Number(bObj.voucherDiscountAmount) || 0)
          + (Number(bObj.loyaltyDiscountAmount) || 0) + (Number(bObj.walletAmountApplied) || 0);
        bObj.finalAmount = Math.max(0, parseFloat((bill.grandTotal - priorReductions).toFixed(2)));
      }
    }

    if (!bObj.tax && bObj.basePrice && bObj.finalAmount) {
      const originalServiceAmount = bill
        ? (Number(bill.originalServiceBase || 0) + Number(bill.originalGST || 0))
        : (bObj.basePrice || 0);
      const knownComponents = originalServiceAmount
        + (bObj.visitingCharges || 0)
        + (bObj.minCartServiceCharge || 0)
        + (bObj.instantMarkupCharged || 0)
        + (bObj.extraChargesTotal || 0)
        - (bObj.discount || 0)
        - (bObj.promoDiscountAmount || 0)
        - (bObj.voucherDiscountAmount || 0)
        - (bObj.loyaltyDiscountAmount || 0);
      if (Math.round(knownComponents) !== Math.round(bObj.finalAmount)) {
        bObj.tax = Math.round(bObj.basePrice * 0.18);
      }
    }

    // 3. Fallback calculation if adminCommission still isn't populated.
    // booking.vendorShare is set for real at ACCEPT time (acceptBooking's calculatedVendorShare —
    // the vendor's actual configured payout for this exact service), long before the booking ever
    // completes. booking.adminCommission, on the other hand, is ONLY ever written once at real
    // completion (commissionService.js#processBookingCompletion). So an accepted-but-not-yet-
    // completed booking with no VendorBill reaches here with a REAL vendorShare but no
    // adminCommission at all — this used to only kick in when BOTH were missing, which they never
    // both were, so adminCommission stayed unset and the frontend independently guessed a flat
    // 20%-of-finalAmount for it while Vendor Earnings showed the real vendorShare figure right
    // next to it. Two numbers from two unrelated formulas, so Admin Commission + Vendor Earnings
    // never actually summed to Grand Total (e.g. a real ₹1250 vendor share next to a guessed
    // ₹320 "20%" admin share on a ₹1599 booking — ₹1570, not ₹1599).
    // Fix: whenever a real vendorShare is already sitting on the booking, admin's pre-completion
    // estimate is simply whatever's left of finalAmount — the two halves can never disagree.
    // Only fall back to a flat commissionPercentage guess when NEITHER figure exists yet.
    if (!bObj.adminCommission && bObj.finalAmount > 0) {
      if (bObj.vendorShare > 0) {
        bObj.adminCommission = parseFloat((bObj.finalAmount - bObj.vendorShare).toFixed(2));
        bObj.vendorEarnings = bObj.vendorShare;
        bObj.isEstimatedSplit = true;
      } else {
        const Settings = require('../../models/Settings');
        const settings = await Settings.findOne({ type: 'global' }).lean();
        const commPct = settings?.commissionPercentage !== undefined ? settings.commissionPercentage : 20;

        bObj.adminCommission = Math.round(bObj.finalAmount * (commPct / 100));
        bObj.vendorShare = bObj.finalAmount - bObj.adminCommission;
        bObj.vendorEarnings = bObj.vendorShare;
        bObj.isEstimatedSplit = true;
      }
    }

    res.status(200).json({
      success: true,
      data: bObj
    });
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking. Please try again.'
    });
  }
};

/**
 * Cancel booking (admin)
 */
const cancelBooking = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const { cancellationReason } = req.body;

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.status === BOOKING_STATUS.CANCELLED) {
      return res.status(400).json({
        success: false,
        message: 'Booking is already cancelled'
      });
    }

    if (booking.status === BOOKING_STATUS.COMPLETED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel completed booking'
      });
    }

    // Update booking
    const isPendingAdmin = booking.status === 'pending_admin';
    booking.status = BOOKING_STATUS.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancelledBy = 'admin';
    booking.cancellationReason = cancellationReason || (isPendingAdmin ? 'Currently no vendor online (Declined by admin)' : 'Cancelled by admin');

    // Refund Loyalty Points if any were redeemed
    if (booking.loyaltyPointsRedeemed > 0 && !booking.loyaltyPointsRefunded) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        await User.findByIdAndUpdate(booking.userId, { $inc: { loyaltyPoints: booking.loyaltyPointsRedeemed } });
        
        await Transaction.create({
          userId: booking.userId,
          type: 'refund',
          amount: booking.loyaltyPointsRedeemed,
          status: 'completed',
          paymentMethod: 'system',
          description: `Refunded ${booking.loyaltyPointsRedeemed} Loyalty Points for booking #${booking.bookingNumber} (admin cancellation)`,
          bookingId: booking._id,
          metadata: { type: 'loyalty_points', pointsRefunded: booking.loyaltyPointsRedeemed }
        });
        booking.loyaltyPointsRefunded = true;
      } catch (refErr) {
        console.error('[AdminCancel] Error refunding loyalty points:', refErr);
      }
    }

    // Refund Wallet Amount if any was applied
    if (booking.walletAmountApplied > 0 && booking.walletAmountRefunded !== true) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        await User.findByIdAndUpdate(booking.userId, { $inc: { 'wallet.balance': booking.walletAmountApplied } });

        await Transaction.create({
          userId: booking.userId,
          type: 'credit',
          amount: booking.walletAmountApplied,
          status: 'completed',
          paymentMethod: 'wallet',
          description: `Refund of ₹${booking.walletAmountApplied} wallet balance for booking #${booking.bookingNumber} (admin cancellation)`,
          bookingId: booking._id,
          balanceAfter: (await User.findById(booking.userId)).wallet?.balance || 0
        });
        booking.walletAmountRefunded = true;
      } catch (walletErr) {
        console.error('[AdminCancel] Error refunding wallet amount:', walletErr);
      }
    }
    // Refund upfront payment to user's wallet if payment was successful
    try {
      const { refundBookingToWallet } = require('../../utils/bookingRefund');
      const refundAmt = await refundBookingToWallet(booking, {
        reason: `Refund of ₹${booking.finalAmount} for booking #${booking.bookingNumber} (${booking.serviceName || 'Service'}) (admin cancellation)`
      });
      if (refundAmt > 0) {
        console.log(`[AdminCancel] Refunded upfront payment of ₹${refundAmt} to user ${booking.userId} wallet.`);
      }
    } catch (refundErr) {
      console.error('[AdminCancel] Error refunding upfront payment to wallet:', refundErr);
    }

    // Refund vendor acceptance fee (lead fee) on cancellation
    try {
      const { refundVendorLeadFee } = require('./vendorBookingController');
      await refundVendorLeadFee(booking._id);
    } catch (refundErr) {
      console.error('[AdminCancelBooking] Error refunding vendor lead fee:', refundErr);
    }

    await booking.save();

    // Release the promo's reserved usage slot — the booking will not be fulfilled either way
    // (cancelled, or no vendor available), so a customer's/global promo redemption shouldn't be
    // permanently burned by it.
    if (booking.promoApplied && booking.promoCodeId) {
      try {
        const { releasePromoUsage } = require('../../utils/promoValidator');
        await releasePromoUsage(booking.promoCodeId);
      } catch (promoReleaseErr) {
        console.error('[AdminCancel] Error releasing promo usage:', promoReleaseErr);
      }
    }

    if (booking.voucherApplied && booking.voucherId) {
      try {
        const { releaseVoucherUsage } = require('../../utils/voucherValidator');
        await releaseVoucherUsage(booking.voucherId, booking.userId);
      } catch (voucherReleaseErr) {
        console.error('[AdminCancel] Error releasing voucher usage:', voucherReleaseErr);
      }
    }

    // Notify everyone attached to this booking of the status change.
    //
    // The vendor half of this used to be missing entirely: an admin cancelling a job a vendor
    // had already accepted told only the customer, so the vendor kept the job on their board and
    // could travel to the address for work that no longer existed. Mirrors the user-cancel path
    // in userBookingController.js.
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: booking.status,
          message: isPendingAdmin ? 'Currently no vendor online.' : 'Booking cancelled by admin.'
        });

        const cancelPayload = {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber,
          message: `Booking #${booking.bookingNumber} has been cancelled by admin.`
        };

        if (booking.vendorId) {
          io.to(`vendor_${booking.vendorId}`).emit('booking_cancelled', cancelPayload);
          io.to(`vendor_${booking.vendorId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status
          });
        }

        if (booking.workerId) {
          io.to(`worker_${booking.workerId}`).emit('booking_cancelled', {
            ...cancelPayload,
            message: `Job #${booking.bookingNumber} has been cancelled by admin.`
          });
          io.to(`worker_${booking.workerId}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            status: booking.status
          });
        }

        // Clear it from the board of every vendor who was offered it but hadn't accepted.
        (booking.notifiedVendors || []).forEach(vId => {
          io.to(`vendor_${vId}`).emit('booking_cancelled', cancelPayload);
          io.to(`vendor_${vId}`).emit('removeVendorBooking', { id: booking._id.toString() });
        });
      }
    } catch (socketErr) {
      console.error('[AdminCancel] Socket notification error:', socketErr);
    }

    // Push/in-app notification for the assigned vendor and worker — a socket event only reaches
    // them if the app is open.
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      const reasonSuffix = cancellationReason ? ` Reason: ${cancellationReason}` : '';

      if (booking.vendorId) {
        await createNotification({
          vendorId: booking.vendorId,
          type: 'booking_cancelled',
          title: 'Booking Cancelled',
          message: `Booking ${booking.bookingNumber} has been cancelled by admin.${reasonSuffix}`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_cancelled',
            bookingId: booking._id.toString(),
            link: `/vendor/booking/${booking._id}`
          }
        });
      }

      if (booking.workerId) {
        await createNotification({
          workerId: booking.workerId,
          type: 'booking_cancelled',
          title: 'Job Cancelled',
          message: `Job ${booking.bookingNumber} has been cancelled by admin.${reasonSuffix}`,
          relatedId: booking._id,
          relatedType: 'booking',
          pushData: {
            type: 'booking_cancelled',
            bookingId: booking._id.toString(),
            link: `/worker/booking/${booking._id}`
          }
        });
      }
    } catch (notifyErr) {
      console.error('[AdminCancel] Vendor/worker notification error:', notifyErr);
    }

    // Expire any outstanding vendor offers so the job can't still be accepted after cancellation.
    try {
      const BookingRequest = require('../../models/BookingRequest');
      await BookingRequest.updateMany(
        { bookingId: booking._id, status: { $in: ['PENDING', 'VIEWED'] } },
        { $set: { status: 'EXPIRED' } }
      );
    } catch (brErr) {
      console.error('[AdminCancel] Failed to expire BookingRequests:', brErr);
    }

    // ── Update Vendor Performance Stats & Availability ──
    if (booking.vendorId) {
      try {
        const { updateVendorStats } = require('../../utils/vendorStatsHelper');
        updateVendorStats(booking.vendorId);

        // Also free up the vendor's availability so they appear online to new users
        const Vendor = require('../../models/Vendor');
        await Vendor.findByIdAndUpdate(booking.vendorId, {
          availability: 'AVAILABLE',
          workStatus: 'available',
          availabilityStatus: 'ONLINE',
          reservedFrom: null,
          reservedBookingId: null
        });
        await Vendor.updateWorkStatus(booking.vendorId);
      } catch (statsErr) {
        console.error('Error updating vendor stats after admin cancellation:', statsErr);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully',
      data: booking
    });
  } catch (error) {
    console.error('Cancel booking error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to cancel booking. Please try again.'
    });
  }
};

/**
 * Get booking analytics
 */
const getBookingAnalytics = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.createdAt = {};
      if (startDate) dateFilter.createdAt.$gte = new Date(startDate);
      if (endDate) dateFilter.createdAt.$lte = new Date(endDate);
    }

    // Zone scoping — merged into every $match below via the dateFilter spread. Super Admin
    // gets {} (no restriction).
    Object.assign(dateFilter, await getZoneMatchFilter(req.user, 'zoneId'));

    // Total bookings
    const totalBookings = await Booking.countDocuments(dateFilter);

    // Bookings by status
    const bookingsByStatus = await Booking.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    // Bookings by payment status
    const bookingsByPaymentStatus = await Booking.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$paymentStatus',
          count: { $sum: 1 },
          totalAmount: { $sum: '$finalAmount' }
        }
      }
    ]);

    // Revenue analytics
    const revenueStats = await Booking.aggregate([
      {
        $match: {
          ...dateFilter,
          paymentStatus: 'success'
        }
      },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$finalAmount' },
          totalBookings: { $sum: 1 },
          averageBookingValue: { $avg: '$finalAmount' }
        }
      }
    ]);

    // Daily bookings trend (last 30 days)
    const dailyTrend = await Booking.aggregate([
      {
        $match: {
          ...dateFilter,
          createdAt: {
            $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
          }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          count: { $sum: 1 },
          revenue: { $sum: '$finalAmount' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalBookings,
        bookingsByStatus: bookingsByStatus.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        bookingsByPaymentStatus: bookingsByPaymentStatus.reduce((acc, item) => {
          acc[item._id] = {
            count: item.count,
            totalAmount: item.totalAmount
          };
          return acc;
        }, {}),
        revenue: revenueStats[0] || {
          totalRevenue: 0,
          totalBookings: 0,
          averageBookingValue: 0
        },
        dailyTrend
      }
    });
  } catch (error) {
    console.error('Get booking analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch analytics. Please try again.'
    });
  }
};

/**
 * Assign vendor to booking (admin)
 */
const assignVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const { vendorId } = req.body;

    if (!vendorId) {
      return res.status(400).json({
        success: false,
        message: 'Vendor ID is required'
      });
    }

    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    const Vendor = require('../../models/Vendor');
    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Zone checks — this endpoint previously had none at all, so any admin could assign any
    // vendor to any booking. 1) the acting admin must own the booking's own zone (Super Admin
    // exempt). 2) the target vendor must actually serve that zone — no cross-zone assignment.
    const zoneScope = req.zoneScope;
    if (zoneScope && !zoneScope.isSuperAdmin) {
      if (!booking.zoneId || !zoneScope.zoneIds.includes(booking.zoneId.toString())) {
        return res.status(403).json({
          success: false,
          message: 'This booking does not belong to your assigned zone.'
        });
      }
    }

    const vendorZoneIds = new Set([
      ...(vendor.zoneId ? [vendor.zoneId.toString()] : []),
      ...((vendor.zoneIds || []).map(z => z.toString()))
    ]);
    if (vendorZoneIds.size > 0 && booking.zoneId && !vendorZoneIds.has(booking.zoneId.toString())) {
      return res.status(400).json({
        success: false,
        message: `${vendor.businessName || vendor.name} does not serve this booking's zone. Choose a vendor assigned to the same zone.`
      });
    }

    // Service scope — the same category + all-sub-categories rule auto-dispatch applies. Without
    // this an admin could assign a vendor who covers only part of the booked card, which is the
    // one thing the customer-facing matching is built to prevent.
    const { checkVendorEligibilityForBooking } = require('../../services/vendorMatchService');
    const eligibility = await checkVendorEligibilityForBooking(vendor._id, booking);
    if (!eligibility.eligible) {
      const vendorLabel = vendor.businessName || vendor.name;
      const message = eligibility.reason === 'category'
        ? `${vendorLabel} is not assigned the "${booking.serviceCategory}" category.`
        : `${vendorLabel} does not cover all services in this booking${
            eligibility.missingSubCategories?.length
              ? ` — missing: ${eligibility.missingSubCategories.join(', ')}`
              : ''
          }.`;
      return res.status(400).json({
        success: false,
        code: 'VENDOR_NOT_ELIGIBLE',
        message
      });
    }

    // Update booking details
    booking.vendorId = vendor._id;
    booking.status = 'requested'; // Set to requested, so vendor gets accept/decline popup
    booking.assignedByAdmin = true;
    booking.notifiedVendors = [vendor._id];
    booking.assignedAt = new Date();
    booking.adminAssignExpiresAt = new Date(Date.now() + 60 * 1000); // 1 minute expiry

    // Calculate required credits for lead acceptance fee preview
    let requiredCredits = 0;
    try {
      const { getRequiredCreditsForBooking } = require('../../services/bookingScheduler');
      requiredCredits = await getRequiredCreditsForBooking(booking);
    } catch (creditErr) {
      console.error('[AssignVendor] Error calculating required credits:', creditErr);
    }
    booking.requiredCredits = requiredCredits;
    booking.deductionAmount = requiredCredits;

    // isSelfJob stays at its schema default (false) here otherwise, unlike acceptBooking's own
    // hasWorkers check — an admin-assigned booking never runs that check at all, so a vendor with
    // zero registered workers still had BookingDetails' "Assignment Details" card offer them a
    // meaningless "Assign Worker" choice (there is, and can only ever be, one option: themselves)
    // for the whole window between admin assigning it and the vendor tapping Accept. A vendor
    // with no workers can only ever do the job themselves, so this is a correctness fix, not just
    // a UI nicety — pre-committing it here means the vendor never sees a choice that was never
    // real to begin with.
    try {
      // Category-aware, not a raw worker count — a vendor whose only workers are in a different
      // category has nobody eligible for THIS booking either. See workerMatchHelper.js.
      const { hasEligibleWorkerForBooking } = require('../../utils/workerMatchHelper');
      const hasWorkers = await hasEligibleWorkerForBooking(vendor._id, booking);
      if (!hasWorkers) {
        booking.isSelfJob = true;
      }
    } catch (workerCheckErr) {
      console.error('[AssignVendor] Failed to check vendor worker count:', workerCheckErr);
    }

    await booking.save();

    // Create BookingRequest for vendor
    const BookingRequest = require('../../models/BookingRequest');
    await BookingRequest.deleteMany({ bookingId: booking._id }); // Clear old requests
    await BookingRequest.create({
      bookingId: booking._id,
      vendorId: vendor._id,
      status: 'PENDING',
      wave: 1,
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + 60 * 1000) // 1 minute
    });

    // Trigger socket notifications for vendor and user
    try {
      const io = req.app.get('io');
      if (io) {
        const User = require('../../models/User');
        const { sanitizeCustomerNameForVendor } = require('../../utils/customerPrivacy');
        const user = await User.findById(booking.userId).select('name phone').lean();

        // Emit new booking request popup to vendor
        io.to(`vendor_${vendor._id.toString()}`).emit('new_booking_request', {
          bookingId: booking._id,
          serviceName: booking.serviceName,
          customerName: sanitizeCustomerNameForVendor(user?.name),
          // Deliberately not sending the customer's phone here — this is the pre-accept alert
          // popup; see BookingAlertModal.jsx's own comment for why it must stay hidden until the
          // vendor actually accepts the job (getBookingById's phoneRevealedStatuses).
          scheduledDate: booking.scheduledDate,
          scheduledTime: booking.scheduledTime,
          price: booking.finalAmount,
          vendorEarnings: booking.vendorShare || 0,
          requiredCredits: requiredCredits,
          deductionAmount: requiredCredits,
          address: booking.address,
          distance: 0,
          serviceCategory: booking.serviceCategory,
          brandName: booking.brandName,
          brandIcon: booking.brandIcon,
          categoryIcon: booking.categoryIcon,
          // Full list of everything booked together, same as the auto-dispatch pop-up.
          bookedItems: booking.bookedItems || [],
          createdAt: new Date(), // Use current time for admin-assigned
          expiresAt: new Date(Date.now() + 60 * 1000).toISOString(), // 1 minute
          status: booking.status,
          serviceType: booking.serviceType || 'service',
          assignedByAdmin: true,
          playSound: true,
          message: `Admin has manually assigned a booking request to you!`
        });

        // Emit status update to user
        io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
          bookingId: booking._id.toString(),
          status: 'requested'
        });
      }
    } catch (socketErr) {
      console.error('[AdminAssignVendor] Socket notification error:', socketErr);
    }

    // Trigger FCM push notification to vendor
    try {
      const { sendNotificationToVendor } = require('../../services/firebaseAdmin');
      if (vendor.fcmToken) {
        await sendNotificationToVendor(vendor._id.toString(), {
          title: '🎉 New Job Assigned by Admin!',
          body: `Admin has assigned you booking #${booking.bookingNumber}. Please respond within 1 minute.`,
          bookingId: booking._id.toString()
        });
      }
    } catch (fcmErr) {
      console.error('[AdminAssignVendor] FCM notification error:', fcmErr);
    }

    // Schedule auto-revert after 1 minute if vendor doesn't accept
    setTimeout(async () => {
      try {
        const freshBooking = await Booking.findById(booking._id);
        if (freshBooking && freshBooking.status === 'requested' && (freshBooking.assignedByAdmin || String(freshBooking.vendorId) === String(vendor._id))) {
          console.log(`[AdminAssign] Timer expired for booking ${freshBooking.bookingNumber}. Reverting to pending_admin.`);
          freshBooking.vendorId = null;
          freshBooking.status = 'pending_admin';
          freshBooking.assignedByAdmin = false;
          freshBooking.isSelfJob = false;
          freshBooking.adminAssignExpiresAt = null;
          freshBooking.cancellationReason = `Vendor ${vendor.businessName || vendor.name} did not respond to admin assignment within 1 minute.`;
          await freshBooking.save();

          // Expire the BookingRequest
          await BookingRequest.updateMany(
            { bookingId: booking._id, vendorId: vendor._id, status: 'PENDING' },
            { status: 'EXPIRED', respondedAt: new Date() }
          );

          const io = req.app.get('io');
          if (io) {
            // Notify admin
            io.to('all_admins').emit('admin_booking_requested', {
              bookingId: booking._id.toString(),
              bookingNumber: freshBooking.bookingNumber,
              status: 'pending_admin',
              message: `Vendor ${vendor.businessName || vendor.name} did not respond. Please reassign.`
            });
            io.to(`booking_${booking._id.toString()}`).emit('booking_updated', {
              bookingId: booking._id.toString(),
              status: 'pending_admin'
            });
            // Remove popup from vendor
            io.to(`vendor_${vendor._id.toString()}`).emit('booking_taken', {
              bookingId: booking._id.toString(),
              message: 'Admin assignment expired. You did not respond in time.'
            });
          }
        }
      } catch (err) {
        console.error('[AdminAssign] Timer revert error:', err);
      }
    }, 60 * 1000); // 1 minute

    res.status(200).json({
      success: true,
      message: 'Vendor assigned successfully. They have 1 minute to respond.',
      data: booking
    });
  } catch (error) {
    console.error('Assign vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to assign vendor. Please try again.'
    });
  }
};

const approveCancelBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.cancelRequestStatus !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending cancellation request for this booking' });
    }

    const isPaid = ['success', 'completed', 'paid', 'partially_paid'].includes(booking.paymentStatus?.toLowerCase());
    if (isPaid) {
      try {
        const User = require('../../models/User');
        const Transaction = require('../../models/Transaction');
        
        const refundAmount = booking.paymentStatus?.toLowerCase() === 'partially_paid' ? (booking.codAdvanceAmount || 0) : booking.finalAmount;

        const existingTxn = await Transaction.findOne({
          userId: booking.userId,
          bookingId: booking._id,
          type: 'refund'
        });

        if (existingTxn) {
          booking.paymentStatus = 'refunded';
          console.log(`[AdminApproveCancel] User refund already processed for booking #${booking.bookingNumber}`);
        } else if (refundAmount > 0) {
          const userDoc = await User.findById(booking.userId);
          if (userDoc) {
            const balanceBefore = userDoc.wallet.balance || 0;
            userDoc.wallet.balance = balanceBefore + refundAmount;
            await userDoc.save();

            // Create refund transaction
            await Transaction.create({
              userId: booking.userId,
              type: 'refund',
              amount: refundAmount,
              status: 'completed',
              paymentMethod: 'system',
              description: `Refund of ₹${refundAmount} for cancelled booking #${booking.bookingNumber} (${booking.serviceName || 'Service'})`,
              bookingId: booking._id,
              referenceType: 'cancellation_refund',
              balanceBefore: balanceBefore,
              balanceAfter: userDoc.wallet.balance
            });
            
            booking.paymentStatus = 'refunded';
            booking.penalty = 0;
            console.log(`[AdminApproveCancel] Refunded ₹${refundAmount} to user ${booking.userId} wallet. Balance: ${balanceBefore} → ${userDoc.wallet.balance}`);
          }
        }
      } catch (refundErr) {
        console.error('[AdminApproveCancel] Error refunding upfront payment to wallet:', refundErr);
      }
    }

    // Process actual cancellation
    booking.status = 'cancelled';
    booking.cancelledAt = new Date();
    booking.cancellationReason = `Approved Request: ${booking.cancelRequestReason}`;
    booking.cancelledBy = `admin (via ${booking.cancelRequestedBy} request)`;
    booking.cancelRequestStatus = 'approved';

    // Refund vendor acceptance fee (lead fee) on cancellation approval
    try {
      const { refundVendorLeadFee } = require('./vendorBookingController');
      await refundVendorLeadFee(booking._id);
    } catch (refundErr) {
      console.error('[AdminApproveCancel] Error refunding vendor lead fee:', refundErr);
    }

    await booking.save();

    // Release the promo's reserved usage slot now that the cancellation is actually finalized.
    if (booking.promoApplied && booking.promoCodeId) {
      try {
        const { releasePromoUsage } = require('../../utils/promoValidator');
        await releasePromoUsage(booking.promoCodeId);
      } catch (promoReleaseErr) {
        console.error('[AdminApproveCancel] Error releasing promo usage:', promoReleaseErr);
      }
    }

    if (booking.voucherApplied && booking.voucherId) {
      try {
        const { releaseVoucherUsage } = require('../../utils/voucherValidator');
        await releaseVoucherUsage(booking.voucherId, booking.userId);
      } catch (voucherReleaseErr) {
        console.error('[AdminApproveCancel] Error releasing voucher usage:', voucherReleaseErr);
      }
    }

    console.log(`[AdminCancel] Cancellation approved for booking ${booking.bookingNumber}`);

    // If vendor was assigned, notify vendor that it's cancelled and free up their availability!
    if (booking.vendorId) {
      const Vendor = require('../../models/Vendor');
      await Vendor.findByIdAndUpdate(booking.vendorId, {
        $set: {
          availabilityStatus: 'ONLINE',
          availability: 'AVAILABLE',
          reservedFrom: null,
          reservedBookingId: null
        }
      });
      try {
        const io = req.app.get('io');
        if (io) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_cancelled', {
            bookingId: booking._id.toString(),
            bookingNumber: booking.bookingNumber,
            message: 'Booking cancellation request has been approved by admin.'
          });
        }
      } catch (err) {
        // Socket delivery is best-effort; the cancellation itself already succeeded.
        console.error('Failed to emit booking_cancelled to vendor:', err);
      }
    }

    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${booking.userId.toString()}`).emit('booking_cancelled', {
          bookingId: booking._id.toString(),
          bookingNumber: booking.bookingNumber
        });
      }
    } catch (err) {
      // Socket delivery is best-effort; the cancellation itself already succeeded.
      console.error('Failed to emit booking_cancelled to user:', err);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request approved and booking cancelled successfully',
      data: booking
    });
  } catch (error) {
    console.error('Approve cancel error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve cancellation request' });
  }
};

const rejectCancelBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.cancelRequestStatus !== 'pending') {
      return res.status(400).json({ success: false, message: 'No pending cancellation request for this booking' });
    }

    booking.cancelRequestStatus = 'rejected';
    await booking.save();

    console.log(`[AdminCancel] Cancellation request rejected for booking ${booking.bookingNumber}`);

    try {
      const io = req.app.get('io');
      if (io) {
        if (booking.cancelRequestedBy === 'vendor' && booking.vendorId) {
          io.to(`vendor_${booking.vendorId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            message: 'Your cancellation request was rejected by admin.'
          });
        } else {
          io.to(`user_${booking.userId.toString()}`).emit('booking_updated', {
            bookingId: booking._id.toString(),
            message: 'Your cancellation request was rejected by admin.'
          });
        }
      }
    } catch (err) {
      // Socket delivery is best-effort; the rejection itself already succeeded.
      console.error('Failed to emit cancellation-rejected notification:', err);
    }

    res.status(200).json({
      success: true,
      message: 'Cancellation request rejected successfully',
      data: booking
    });
  } catch (error) {
    console.error('Reject cancel error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject cancellation request' });
  }
};

module.exports = {
  getAllBookings,
  getBookingById,
  cancelBooking,
  getBookingAnalytics,
  assignVendor,
  approveCancelBooking,
  rejectCancelBooking
};

