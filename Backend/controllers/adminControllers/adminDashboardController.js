const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Worker = null; // Worker system removed
const Booking = require('../../models/Booking');
const Withdrawal = require('../../models/Withdrawal');
const Settlement = require('../../models/Settlement');
const Scrap = require('../../models/Scrap');
const { BOOKING_STATUS, PAYMENT_STATUS, VENDOR_STATUS, PAID_PAYMENT_STATUSES } = require('../../utils/constants');
const {
  getVendorQueryFilter,
  getWorkerQueryFilter,
  getBookingQueryFilter,
  getCityOnlyFilter,
  getAggregateMatchFilter,
  getZoneMatchFilter
} = require('../../utils/adminFilterHelper');

/**
 * Get overall dashboard stats
 */
const getDashboardStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.createdAt = {};
      if (startDate) dateFilter.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        dateFilter.createdAt.$lte = end;
      }
    }

    // Revenue date filter (use completedAt for revenue consistency)
    const revenueDateFilter = {};
    if (startDate || endDate) {
      revenueDateFilter.completedAt = {};
      if (startDate) revenueDateFilter.completedAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        revenueDateFilter.completedAt.$lte = end;
      }
    }

    // City Admin Filters
    const cityFilter = await getCityOnlyFilter(req.user);
    const vendorFilter = await getVendorQueryFilter(req.user);

    const workerFilter = await getWorkerQueryFilter(req.user);
    const bookingFilter = await getBookingQueryFilter(req.user);

    // Total counts (overall platform totals)
    const totalUsers = await User.countDocuments({ isDeleted: { $ne: true }, ...cityFilter });
    const totalVendors = await Vendor.countDocuments({ isDeleted: { $ne: true }, ...vendorFilter });
    const totalWorkers = 0;
    const totalBookings = await Booking.countDocuments({ ...dateFilter, ...bookingFilter });

    // Booking stats
    const pendingBookings = await Booking.countDocuments({
      ...dateFilter,
      ...bookingFilter,
      status: { $nin: [BOOKING_STATUS.COMPLETED, BOOKING_STATUS.CANCELLED] }
    });
    const completedBookings = await Booking.countDocuments({
      ...dateFilter,
      ...bookingFilter,
      status: BOOKING_STATUS.COMPLETED
    });
    const cancelledBookings = await Booking.countDocuments({
      ...dateFilter,
      ...bookingFilter,
      status: BOOKING_STATUS.CANCELLED
    });

    const revenueMatch = await getAggregateMatchFilter(req.user, 'booking');

    // Revenue stats
    const revenueResult = await Booking.aggregate([
      {
        $match: {
          ...revenueMatch,
          status: BOOKING_STATUS.COMPLETED,
          paymentStatus: { $in: PAID_PAYMENT_STATUSES },
          ...revenueDateFilter
        }
      },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$finalAmount' },
          totalBookings: { $sum: 1 }
        }
      }
    ]);

    const revenue = revenueResult[0] || { totalRevenue: 0, totalBookings: 0 };
    const platformCommission = 0; // DISABLED: Commission removed

    // Finance split snapshots are written when a booking completes. Keeping this aggregation on
    // completed, paid bookings makes the dashboard match the actual payment-flow breakdown.
    const financeResult = await Booking.aggregate([
      {
        $match: {
          ...revenueMatch,
          status: BOOKING_STATUS.COMPLETED,
          paymentStatus: { $in: PAID_PAYMENT_STATUSES },
          ...revenueDateFilter
        }
      },
      {
        $group: {
          _id: null,
          bookingCollections: { $sum: { $ifNull: ['$finalAmount', 0] } },
          partnerGross: { $sum: { $ifNull: ['$taxBreakdown.vendor.totals.base', '$vendorShare'] } },
          partnerTaxable: { $sum: { $ifNull: ['$taxBreakdown.vendor.totals.taxableBase', '$vendorShare'] } },
          partnerGst: { $sum: { $ifNull: ['$taxBreakdown.vendor.taxPaid', 0] } },
          partnerNetPayout: { $sum: { $ifNull: ['$vendorShare', 0] } },
          platformGross: { $sum: { $ifNull: ['$adminMarginGross', 0] } },
          platformTaxable: { $sum: { $ifNull: ['$adminMarginNet', 0] } },
          platformGst: { $sum: { $ifNull: ['$adminMarginGst', 0] } },
          vendorCommission: { $sum: { $ifNull: ['$taxBreakdown.vendor.commissionPaid', 0] } }
        }
      }
    ]);
    const finance = financeResult[0] || {
      bookingCollections: 0,
      partnerGross: 0,
      partnerTaxable: 0,
      partnerGst: 0,
      partnerNetPayout: 0,
      platformGross: 0,
      platformTaxable: 0,
      platformGst: 0,
      vendorCommission: 0
    };

    // Vendor approval stats
    const pendingVendors = await Vendor.countDocuments({ approvalStatus: { $in: [VENDOR_STATUS.PENDING, 'signup_only'] }, isDeleted: { $ne: true }, ...vendorFilter });
    const approvedVendors = await Vendor.countDocuments({ approvalStatus: VENDOR_STATUS.APPROVED, isDeleted: { $ne: true }, ...vendorFilter });

    // Withdrawal & Settlement stats (Use generic booking filter since it uses vendorId)
    const financialFilter = await getBookingQueryFilter(req.user);
    const [pendingWithdrawalResult, pendingSettlementResult] = await Promise.all([
      Withdrawal.aggregate([
        { $match: { status: 'pending', ...dateFilter, ...financialFilter } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }
      ]),
      Settlement.aggregate([
        { $match: { status: 'pending', ...dateFilter, ...financialFilter } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }
      ])
    ]);
    const pendingWithdrawals = pendingWithdrawalResult[0]?.count || 0;
    const pendingWithdrawalAmount = pendingWithdrawalResult[0]?.amount || 0;
    const pendingSettlementsCount = pendingSettlementResult[0]?.count || 0;
    const pendingSettlementAmount = pendingSettlementResult[0]?.amount || 0;
    const pendingScraps = await Scrap.countDocuments({ status: 'pending', ...dateFilter, ...cityFilter });

    // Recent activities (filtered by period) — exclude heavy Base64 image fields
    const recentActivityDocs = await Booking.find({ ...dateFilter, ...bookingFilter })
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('userId', 'name phone')
      .populate('vendorId', 'name businessName')
      .populate('serviceId', 'title')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const recentBookings = recentActivityDocs.map(b => ({
      id: b.bookingNumber || b._id,
      _id: b._id,
      status: b.status,
      user: { name: b.userId?.name || 'Customer' },
      serviceType: b.serviceId?.title || b.serviceName,
      price: b.finalAmount || b.basePrice || 0,
      createdAt: b.createdAt,
      acceptedAt: b.acceptedAt,
      assignedAt: b.assignedAt,
      visitedAt: b.visitedAt,
      completedAt: b.completedAt,
      workerPaymentStatus: b.workerPaymentStatus
    }));

    res.status(200).json({
      success: true,
      data: {
        stats: {
          totalUsers,
          totalVendors,
          totalWorkers,
          totalBookings,
          pendingBookings,
          completedBookings,
          cancelledBookings,
          totalRevenue: revenue.totalRevenue,
          platformCommission,
          pendingVendors,
          approvedVendors,
          pendingWithdrawals,
          pendingSettlements: pendingSettlementsCount,
          pendingWithdrawalAmount,
          pendingSettlementAmount,
          finance,
          pendingScraps
        },
        recentBookings
      }
    });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard stats. Please try again.'
    });
  }
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const istMonthKey = (d) => {
  const t = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * GET /api/admin/dashboard/painting-revenue?months=12
 *
 * Painting revenue (the painting WORK: jobs after the customer accepted a quotation) and, month by month, the total
 * of painting + every other booking:
 *   painting revenue = value of the COMPLETED painting jobs, in the month they were completed
 *   other bookings   = completed and paid bookings (the survey fee included), in the month they were completed
 *   month total      = painting + other bookings
 * plus the money side of painting: collected (online / cash), still to collect, the platform profit and the vendor payouts.
 */
const getPaintingRevenue = async (req, res) => {
  try {
    const PaintingJob = require('../../models/PaintingJob');
    const months = Math.min(24, Math.max(1, parseInt(req.query.months, 10) || 12));
    const now = new Date();
    const keys = [];
    for (let i = months - 1; i >= 0; i -= 1) {
      const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      keys.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    const from = new Date(`${keys[0]}-01T00:00:00+05:30`);

    const jobScope = await getZoneMatchFilter(req.user, 'zoneId');
    const bookingScope = await getAggregateMatchFilter(req.user, 'booking');
    const tz = 'Asia/Kolkata';

    const [paintMonthly, otherMonthly, all] = await Promise.all([
      PaintingJob.aggregate([
        { $match: { ...jobScope, status: 'COMPLETED' } },
        { $addFields: { doneAt: { $ifNull: ['$completion.completedAt', '$updatedAt'] } } },
        { $match: { doneAt: { $gte: from } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$doneAt', timezone: tz } }, revenue: { $sum: '$totalAmount' }, jobs: { $sum: 1 } } }
      ]),
      Booking.aggregate([
        { $match: { ...bookingScope, status: BOOKING_STATUS.COMPLETED, paymentStatus: { $in: PAID_PAYMENT_STATUSES }, completedAt: { $gte: from } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$completedAt', timezone: tz } }, revenue: { $sum: '$finalAmount' }, bookings: { $sum: 1 } } }
      ]),
      PaintingJob.find({ ...jobScope, status: { $ne: 'CANCELLED' } })
        .select('status totalAmount advance balance payout completion updatedAt').lean()
    ]);

    const paintBy = new Map(paintMonthly.map((r) => [r._id, r]));
    const otherBy = new Map(otherMonthly.map((r) => [r._id, r]));
    const monthly = keys.map((k) => {
      const [y, m] = k.split('-').map(Number);
      const painting = money2(paintBy.get(k)?.revenue);
      const other = money2(otherBy.get(k)?.revenue);
      return { month: k, label: `${MONTHS[m - 1]} ${y}`, painting, otherBookings: other, total: money2(painting + other), paintingJobs: paintBy.get(k)?.jobs || 0, otherCount: otherBy.get(k)?.bookings || 0 };
    });

    // money side, all time (every non-cancelled job)
    const paid = (p) => (p?.status === 'paid' ? Number(p.amount) || 0 : 0);
    const sum = { jobs: all.length, completedJobs: 0, completedValue: 0, inProgressValue: 0, collectedOnline: 0, collectedCash: 0, toCollect: 0, platformProfit: 0, vendorPayouts: 0, materialPaid: 0, paidToWallet: 0, cashKept: 0, adminDue: 0, unsettledJobs: 0 };
    all.forEach((j) => {
      const total = Number(j.totalAmount) || 0;
      if (j.status === 'COMPLETED') { sum.completedJobs += 1; sum.completedValue += total; } else sum.inProgressValue += total;
      [j.advance, j.balance].forEach((p) => { const a = paid(p); if (a > 0) { if (p.method === 'online') sum.collectedOnline += a; else sum.collectedCash += a; } });
      sum.toCollect += Math.max(0, total - paid(j.advance) - paid(j.balance));
      if (j.payout?.settled) {
        sum.platformProfit += Number(j.payout.platformNet) || 0;
        sum.vendorPayouts += Number(j.payout.vendorNet) || 0;
        sum.materialPaid += Number(j.payout.materialAmount) || 0;
        sum.paidToWallet += Number(j.payout.creditedToWallet) || 0;
        sum.cashKept += Number(j.payout.cashKept) || 0;
        sum.adminDue += Number(j.payout.adminDue) || 0;
      } else if (j.status === 'COMPLETED') sum.unsettledJobs += 1;
    });
    Object.keys(sum).forEach((k) => { if (!['jobs', 'completedJobs', 'unsettledJobs'].includes(k)) sum[k] = money2(sum[k]); });
    sum.collected = money2(sum.collectedOnline + sum.collectedCash);

    const thisKey = istMonthKey(now);
    const thisMonth = monthly.find((m) => m.month === thisKey) || { painting: 0, otherBookings: 0, total: 0, paintingJobs: 0 };
    const yearTotals = monthly.reduce((t, m) => ({ painting: t.painting + m.painting, otherBookings: t.otherBookings + m.otherBookings, total: t.total + m.total }), { painting: 0, otherBookings: 0, total: 0 });

    res.status(200).json({ success: true, data: { months, monthly, thisMonth, periodTotals: { painting: money2(yearTotals.painting), otherBookings: money2(yearTotals.otherBookings), total: money2(yearTotals.total) }, painting: sum } });
  } catch (error) {
    console.error('Get painting revenue error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch painting revenue. Please try again.' });
  }
};

/**
 * Get revenue analytics
 */
const getRevenueAnalytics = async (req, res) => {
  try {
    const { period = 'monthly', startDate, endDate } = req.query;

    let groupFormat = '%Y-%m';
    if (period === 'daily') {
      groupFormat = '%Y-%m-%d';
    } else if (period === 'weekly') {
      groupFormat = '%Y-%W';
    }

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.completedAt = {};
      if (startDate) dateFilter.completedAt.$gte = new Date(startDate);
      if (endDate) dateFilter.completedAt.$lte = new Date(endDate);
    }

    const revenueMatch = await getAggregateMatchFilter(req.user, 'booking');

    // Revenue analytics
    const revenueData = await Booking.aggregate([
      {
        $match: {
          ...revenueMatch,
          status: BOOKING_STATUS.COMPLETED,
          paymentStatus: { $in: PAID_PAYMENT_STATUSES },
          ...dateFilter
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: groupFormat,
              date: '$completedAt'
            }
          },
          revenue: { $sum: '$finalAmount' },
          bookings: { $sum: 1 },
          platformCommission: { $sum: 0 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        period,
        revenueData
      }
    });
  } catch (error) {
    console.error('Get revenue analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch revenue analytics. Please try again.'
    });
  }
};

/**
 * Get booking trends
 */
const getBookingTrends = async (req, res) => {
  try {
    const { days = 30 } = req.query;

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));

    const bookingMatch = await getAggregateMatchFilter(req.user, 'booking');

    // Daily booking trends
    const trends = await Booking.aggregate([
      {
        $match: {
          ...bookingMatch,
          createdAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt'
            }
          },
          count: { $sum: 1 },
          completed: {
            $sum: {
              $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0]
            }
          },
          cancelled: {
            $sum: {
              $cond: [{ $eq: ['$status', BOOKING_STATUS.CANCELLED] }, 1, 0]
            }
          }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        days: parseInt(days),
        trends
      }
    });
  } catch (error) {
    console.error('Get booking trends error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking trends. Please try again.'
    });
  }
};

/**
 * Get user growth metrics
 */
const getUserGrowthMetrics = async (req, res) => {
  try {
    const { days = 30 } = req.query;

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));

    const cityMatch = await getAggregateMatchFilter(req.user, 'cityOnly');
    const vendorMatch = await getAggregateMatchFilter(req.user, 'vendor');

    // User growth
    const userGrowth = await User.aggregate([
      {
        $match: {
          ...cityMatch,
          createdAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt'
            }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Vendor growth
    const vendorGrowth = await Vendor.aggregate([
      {
        $match: {
          ...vendorMatch,
          createdAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt'
            }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        days: parseInt(days),
        userGrowth,
        vendorGrowth
      }
    });
  } catch (error) {
    console.error('Get user growth metrics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user growth metrics. Please try again.'
    });
  }
};

module.exports = {
  getDashboardStats,
  getRevenueAnalytics,
  getPaintingRevenue,
  getBookingTrends,
  getUserGrowthMetrics
};

