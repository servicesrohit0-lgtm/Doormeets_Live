const Booking = require('../../models/Booking');
const VendorBill = require('../../models/VendorBill');
const VendorDashboardContent = require('../../models/VendorDashboardContent');
const Worker = null; // Worker model removed
const Service = require('../../models/UserService');
const Settings = require('../../models/Settings');
const { BOOKING_STATUS, PAYMENT_STATUS, WORKER_STATUS } = require('../../utils/constants');

/**
 * Get vendor dashboard stats
 */
const getDashboardStats = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const mongoose = require('mongoose');
    const vId = new mongoose.Types.ObjectId(vendorId);

    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';

    let counts = { total: 0, completed: 0, inProgress: 0, pending: 0 };
    let recentBookings = [];
    let rating = 5;
    let vendorEarnings = 0;
    let todayEarnings = 0;
    let workersOnline = 0;
    let globalSettings = {};
    let vendorProfile = {};
    let hasNewTrainingVideo = false;

    if (isWorkerRole) {
      const Worker = require('../../models/Worker');
      const workerDoc = await Worker.findById(vendorId);
      
      const countsResult = await Booking.aggregate([
        { $match: { workerId: vId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0] } },
            inProgress: {
              $sum: {
                $cond: [
                  {
                    $in: ['$status', [
                      BOOKING_STATUS.ACCEPTED, BOOKING_STATUS.ASSIGNED, BOOKING_STATUS.CONFIRMED,
                      BOOKING_STATUS.JOURNEY_STARTED, BOOKING_STATUS.VISITED, BOOKING_STATUS.IN_PROGRESS,
                      BOOKING_STATUS.WORK_DONE, 'started', 'reached', 'on_the_way'
                    ]]
                  }, 1, 0
                ]
              }
            }
          }
        }
      ]);
      counts = countsResult[0] || { total: 0, completed: 0, inProgress: 0, pending: 0 };
      
      recentBookings = await Booking.find({ workerId: vId })
        .sort({ createdAt: -1 })
        .limit(15)
        .populate('userId', 'name phone')
        .populate('serviceId', 'title iconUrl categoryId');

      // A worker's own earnings/wallet were never computed here at all — vendorEarnings and
      // todayEarnings stayed at their 0 initial values for every worker session, and
      // vendorProfile carried no `wallet` field, so the dashboard's "Wallet Balance" and "Today's
      // Earnings" cards always showed 0 for a worker regardless of their real balance. Mirrors
      // commissionService.js's own earnings_credit Transaction, which is tagged with workerId
      // whenever a worker performed the job (cash or online) — see processBookingCompletion.
      const Transaction = require('../../models/Transaction');
      const [workerEarningsResult, workerTodayEarningsResult] = await Promise.all([
        Transaction.aggregate([
          { $match: { workerId: vId, type: 'earnings_credit' } },
          { $group: { _id: null, total: { $sum: '$amount' } } }
        ]),
        Transaction.aggregate([
          { $match: { workerId: vId, type: 'earnings_credit', createdAt: { $gte: (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })() } } },
          { $group: { _id: null, total: { $sum: '$amount' } } }
        ])
      ]);
      vendorEarnings = workerEarningsResult[0]?.total || 0;
      todayEarnings = workerTodayEarningsResult[0]?.total || 0;

      vendorProfile = {
        isOnline: workerDoc?.status === 'ONLINE' || workerDoc?.status === 'active',
        isSubscriptionActive: true,
        performanceScore: 100,
        level: 3,
        currentLevel: 'L3',
        commissionRate: 0,
        // No credits/dues ledger for workers (that's a vendor-only concept) — just their real ₹
        // wallet balance, which the frontend converts to Credits using the same shared rate.
        wallet: { balance: workerDoc?.wallet?.balance || 0 }
      };

      const Settings = require('../../models/Settings');
      globalSettings = await Settings.findOne({ type: 'global' }).lean();
    } else {
      // ── Get categories from req.user (from auth middleware) ──
      const vendorCategories = [
        ...(Array.isArray(req.user.categories) ? req.user.categories : []),
        ...(Array.isArray(req.user.service) ? req.user.service : [])
      ];

      // ─── SINGLE PARALLEL BLAST ───────────────────────────────────────────────
      const [bookingData, workersOnlineCount, earningsResult, todayEarningsResult] = await Promise.all([
        Booking.aggregate([
          {
            $match: {
              $or: [
                { vendorId: vId, status: { $ne: BOOKING_STATUS.AWAITING_PAYMENT } },
                {
                  vendorId: null,
                  status: { $in: [BOOKING_STATUS.REQUESTED, BOOKING_STATUS.SEARCHING] },
                  'potentialVendors.vendorId': vId
                }
              ]
            }
          },
          {
            $facet: {
              counts: [
                {
                  $group: {
                    _id: null,
                    total: { $sum: 1 },
                    completed: { $sum: { $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0] } },
                    inProgress: {
                      $sum: {
                        $cond: [
                          {
                            $in: ['$status', [
                              BOOKING_STATUS.ACCEPTED, BOOKING_STATUS.ASSIGNED, BOOKING_STATUS.CONFIRMED,
                              BOOKING_STATUS.JOURNEY_STARTED, BOOKING_STATUS.VISITED, BOOKING_STATUS.IN_PROGRESS,
                              BOOKING_STATUS.WORK_DONE, 'started', 'reached', 'on_the_way'
                            ]]
                          }, 1, 0
                        ]
                      }
                    },
                    pending: {
                      $sum: {
                        $cond: [
                          {
                            $or: [
                              { $and: [{ $eq: ['$vendorId', vId] }, { $eq: ['$status', BOOKING_STATUS.REQUESTED] }] },
                              { $and: [{ $eq: ['$vendorId', null] }, { $in: ['$status', [BOOKING_STATUS.REQUESTED, BOOKING_STATUS.SEARCHING]] }] }
                            ]
                          }, 1, 0
                        ]
                      }
                    }
                  }
                }
              ],
              rating: [
                { $match: { vendorId: vId, rating: { $ne: null } } },
                { $group: { _id: null, avg: { $avg: '$rating' } } }
              ],
              recent: [
                { $sort: { createdAt: -1 } },
                { $limit: 15 },
                {
                  $project: {
                    _id: 1,
                    bookingNumber: 1,
                    status: 1,
                    serviceName: 1,
                    scheduledDate: 1,
                    scheduledTime: 1,
                    finalAmount: 1,
                    vendorEarnings: 1,
                    'address.addressLine1': 1,
                    userId: 1,
                    workerId: 1,
                    serviceId: 1,
                    potentialVendors: 1,
                    serviceCategory: 1,
                    brandName: 1,
                    brandIcon: 1,
                    categoryIcon: 1,
                    createdAt: 1,
                    expiresAt: 1
                  }
                }
              ]
            }
          }
        ]),
        Promise.resolve(0),
        VendorBill.aggregate([
          { $match: { vendorId: vId, status: 'paid' } },
          { $group: { _id: null, total: { $sum: '$vendorTotalEarning' } } }
        ]),
        // Genuinely scoped to today (paidAt, set the moment a bill is marked paid — see
        // collectSelfCash/completeSelfJob) — the "Today's Earnings" card on the vendor Home
        // screen used to just reuse the lifetime total above with no date filter at all, so it
        // showed the same all-time figure under a "today" label, and disagreed with the Wallet
        // page's own (also correct, but conceptually different — current withdrawable balance)
        // number for a completely unrelated reason.
        VendorBill.aggregate([
          { $match: { vendorId: vId, status: 'paid', paidAt: { $gte: (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })() } } },
          { $group: { _id: null, total: { $sum: '$vendorTotalEarning' } } }
        ])
      ]);

      const facet = bookingData[0];
      counts = facet.counts?.[0] || { total: 0, completed: 0, inProgress: 0, pending: 0 };
      recentBookings = facet.recent || [];
      rating = facet.rating?.[0]?.avg || req.user.rating || 0;
      vendorEarnings = earningsResult[0]?.total || 0;
      todayEarnings = todayEarningsResult[0]?.total || 0;
      workersOnline = 0;

      await Booking.populate(recentBookings, [
        { path: 'userId', select: 'name phone', options: { lean: true } },
        { path: 'workerId', select: 'name', options: { lean: true } },
        {
          path: 'serviceId',
          select: 'title iconUrl categoryId',
          populate: { path: 'categoryId', select: 'title' },
          options: { lean: true }
        }
      ]);

      const Settings = require('../../models/Settings');
      const Vendor = require('../../models/Vendor');
      
      const [globalSettingsResult, vendorProfileResult] = await Promise.all([
        Settings.findOne({ type: 'global' }).lean(),
        // 'wallet' was missing from this select — vendorProfile?.wallet was always undefined, so
        // the dashboard's "Wallet Balance" card silently showed ₹0 for every vendor regardless of
        // their real balance (the Wallet page itself reads wallet via a different endpoint —
        // vendorWalletController.getWallet — so that page was never affected by this).
        Vendor.findById(vendorId).select('performanceScore level commissionRate isOnline isActive isSubscriptionActive currentLevel training subscription zoneIds zoneId wallet professions').lean()
      ]);

      globalSettings = globalSettingsResult;
      vendorProfile = vendorProfileResult;

      if (vendorProfile) {
        const { hasNewRequiredVideo } = require('./trainingController');
        hasNewTrainingVideo = await hasNewRequiredVideo(vendorProfile);
      }

      if (!isWorkerRole) {
        try {
          const { ensureVendorOnlineIfAllowed, getVendorOfflineSummary } = require('../../services/vendorOfflineService');
          const [onlineResult, offlineSummary] = await Promise.all([
            ensureVendorOnlineIfAllowed(vendorId).catch(err => {
              console.error('ensureVendorOnlineIfAllowed non-fatal error:', err);
              return { changed: false, isOnline: vendorProfile?.isOnline ?? false };
            }),
            getVendorOfflineSummary(vendorId).catch(err => {
              console.error('getVendorOfflineSummary non-fatal error:', err);
              return null;
            })
          ]);
          if (onlineResult?.changed && vendorProfile) {
            vendorProfile.isOnline = onlineResult.isOnline;
          }
          if (vendorProfile && vendorProfile.isActive === false) {
            vendorProfile.isOnline = false;
          }
          vendorProfile = vendorProfile || {};
          vendorProfile.offlineSchedule = offlineSummary;
        } catch (offlineErr) {
          console.error('Vendor offline service error (non-fatal):', offlineErr);
        }
      }
    }

    // Same admin-configurable ₹-per-Credit rate the Wallet page uses (Settings.walletCreditValue)
    // — sent along so the dashboard can show todayEarnings/walletBalance in Credits too, instead
    // of only wallet.credits (already a Credits figure) having a unit the vendor recognizes.
    const phoneRevealStatuses = new Set(['journey_started', 'visited', 'in_progress', 'work_done', 'work_done_submitted', 'awaiting_next_visit', 'final_settlement']);
    for (const booking of recentBookings) {
      const canRevealCustomerPhone = !globalSettings?.numberMaskingEnabled && phoneRevealStatuses.has(booking.status);
      if (!canRevealCustomerPhone && booking.userId && typeof booking.userId === 'object') booking.userId.phone = undefined;
      if (!canRevealCustomerPhone) booking.customerPhone = undefined;
    }

    const { getWalletCreditValue } = require('../../utils/walletCreditHelper');
    const creditRate = await getWalletCreditValue();

    res.status(200).json({
      success: true,
      data: {
        config: {
          // maxSearchTime is now always DERIVED from waveDuration (the field bookingScheduler.js
          // actually enforces as the real wave/search timeout), never read as its own separately-
          // settable value — the two used to be independent fields that could silently drift out
          // of sync (a stray waveDuration=60s + stale maxSearchTime=5 min meant the vendor pop-up
          // countdown showed 5:00 while the real backend timeout fired at 1:00). One source of
          // truth now; this can never happen again regardless of what sets waveDuration.
          maxSearchTime: Math.max(1, Math.round((globalSettings?.waveDuration || 60) / 60)),
          waveDuration: globalSettings?.waveDuration || 60
        },
        stats: {
          totalBookings: counts.total,
          pendingBookings: counts.pending || 0,
          completedBookings: counts.completed,
          inProgressBookings: counts.inProgress,
          totalRevenue: vendorEarnings,
          vendorEarnings: vendorEarnings,
          todayEarnings: todayEarnings,
          // Vendor: real job-income figure (wallet.earnings). Worker: no earnings/credits ledger
          // at all — just their plain ₹ wallet.balance (see the workerDoc.wallet fallback above).
          walletBalance: vendorProfile?.wallet?.earnings ?? vendorProfile?.wallet?.balance ?? 0,
          walletDues: vendorProfile?.wallet?.dues || 0,
          walletCredits: vendorProfile?.wallet?.credits || 0,
          creditRate,
          isWorkerRole,
          workersOnline,
          rating: parseFloat(rating.toFixed(1)),
          isOnline: vendorProfile?.isOnline ?? req.user.isOnline,
          isSubscriptionActive: vendorProfile?.isSubscriptionActive ?? req.user.isSubscriptionActive,
          subscriptionEndDate: vendorProfile?.subscription?.endDate || null,
          trainingStatus: vendorProfile?.training?.status || 'not_started',
          hasNewTrainingVideo,
          performanceScore: vendorProfile?.performanceScore ?? 100,
          level: vendorProfile?.level ?? 3,
          currentLevel: vendorProfile?.currentLevel || 'L3',
          commissionRate: vendorProfile?.commissionRate ?? 15,
          commissionRates: { level1: 10, level2: 15, level3: 20 },
          platformFeeRates: { level1: 0.5, level2: 1.0, level3: 2.0 },
          offlineSchedule: vendorProfile?.offlineSchedule || null
        },
        recentBookings
      }
    });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard stats' });
  }
};

/**
 * Get revenue analytics
 */
const getRevenueAnalytics = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { period = 'monthly' } = req.query; // daily, weekly, monthly

    let groupFormat = '%Y-%m-%d';
    if (period === 'weekly') {
      groupFormat = '%Y-%W'; // Year-Week
    } else if (period === 'monthly') {
      groupFormat = '%Y-%m'; // Year-Month
    }

    // Revenue analytics from VendorBill
    const revenueData = await VendorBill.aggregate([
      {
        $match: {
          vendorId: vendorId,
          status: 'paid'
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: groupFormat,
              date: '$paidAt'
            }
          },
          revenue: { $sum: '$grandTotal' },
          earnings: { $sum: '$vendorTotalEarning' },
          bookings: { $sum: 1 }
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
 * Get worker performance
 */
const getWorkerPerformance = async (req, res) => {
  try {
    res.status(200).json({
      success: true,
      data: []
    });
  } catch (error) {
    console.error('Get worker performance error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker performance. Please try again.'
    });
  }
};

/**
 * Get service performance metrics
 */
const getServicePerformance = async (req, res) => {
  try {
    const vendorId = req.user.id;

    // Get service stats
    const serviceStats = await Booking.aggregate([
      {
        $match: {
          vendorId: vendorId
        }
      },
      {
        $group: {
          _id: '$serviceId',
          totalBookings: { $sum: 1 },
          completedBookings: {
            $sum: {
              $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0]
            }
          },
          totalRevenue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', BOOKING_STATUS.COMPLETED] },
                    { $eq: ['$paymentStatus', PAYMENT_STATUS.SUCCESS] }
                  ]
                },
                '$finalAmount',
                0
              ]
            }
          },
          averageRating: { $avg: '$rating' }
        }
      }
    ]);

    // Populate service details
    const serviceIds = serviceStats.map(s => s._id);
    const services = await Service.find({ _id: { $in: serviceIds } })
      .select('title iconUrl slug');

    const performance = serviceStats.map(stat => {
      const service = services.find(s => s._id.toString() === stat._id.toString());
      return {
        serviceId: stat._id,
        serviceName: service?.title || 'Unknown Service',
        iconUrl: service?.iconUrl,
        totalBookings: stat.totalBookings,
        completedBookings: stat.completedBookings,
        totalRevenue: stat.totalRevenue,
        averageRating: stat.averageRating ? stat.averageRating.toFixed(2) : null,
        completionRate: stat.totalBookings
          ? ((stat.completedBookings / stat.totalBookings) * 100).toFixed(2)
          : 0
      };
    });

    res.status(200).json({
      success: true,
      data: performance
    });
  } catch (error) {
    console.error('Get service performance error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch service performance. Please try again.'
    });
  }
};

/**
 * Get active dashboard banners/media for vendor app
 */
const getActiveBanners = async (req, res) => {
  try {
    const doc = await VendorDashboardContent.findOne();
    if (!doc) {
      return res.status(200).json({ success: true, data: [] });
    }
    // Filter active banners
    const active = (doc.banners || []).filter(b => b.isActive !== false);
    res.status(200).json({ success: true, data: active });
  } catch (error) {
    console.error('Get active banners error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard banners' });
  }
};

module.exports = {
  getDashboardStats,
  getRevenueAnalytics,
  getWorkerPerformance,
  getServicePerformance,
  getActiveBanners
};


