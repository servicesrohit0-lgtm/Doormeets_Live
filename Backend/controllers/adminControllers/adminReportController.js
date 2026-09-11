const Booking = require('../../models/Booking');
const Vendor = require('../../models/Vendor');
const Worker = require('../../models/Worker');
const User = require('../../models/User');
const Service = require('../../models/UserService');
const Zone = require('../../models/Zone');
const { BOOKING_STATUS, PAYMENT_STATUS, VENDOR_STATUS, PAID_PAYMENT_STATUSES } = require('../../utils/constants');
const { getBookingQueryFilter, getWorkerQueryFilter, getZoneMatchFilter } = require('../../utils/adminFilterHelper');

/**
 * Get Booking Report Data
 */
exports.getBookingReport = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const filter = {};
    if (startDate && endDate) {
      filter.createdAt = { $gte: new Date(startDate), $lte: new Date(endDate) };
    }

    // Zone scoping — this report had none at all before.
    Object.assign(filter, await getBookingQueryFilter(req.user));

    // Status distribution
    const statusDistribution = await Booking.aggregate([
      { $match: filter },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    // Service category distribution
    const serviceDistribution = await Booking.aggregate([
      { $match: filter },
      {
        $lookup: {
          from: 'userservices',
          localField: 'serviceId',
          foreignField: '_id',
          as: 'serviceObj'
        }
      },
      {
        $lookup: {
          from: 'subcategories',
          localField: 'subCategoryId',
          foreignField: '_id',
          as: 'subCatObj'
        }
      },
      {
        $group: {
          _id: {
            $ifNull: [
              { $arrayElemAt: ['$serviceObj.title', 0] },
              { $arrayElemAt: ['$subCatObj.title', 0] },
              '$serviceName',
              '$serviceCategory',
              'Other Services'
            ]
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    // Monthly trends
    const monthlyTrends = await Booking.aggregate([
      { $match: filter },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          total: { $sum: 1 },
          completed: {
            $sum: { $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0] }
          },
          cancelled: {
            $sum: { $cond: [{ $eq: ['$status', BOOKING_STATUS.CANCELLED] }, 1, 0] }
          }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        statusDistribution,
        serviceDistribution,
        monthlyTrends
      }
    });
  } catch (error) {
    console.error('Booking report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch booking report' });
  }
};

/**
 * Get Vendor Report Data
 */
exports.getVendorReport = async (req, res) => {
  try {
    const { getVendorQueryFilter, getBookingQueryFilter } = require('../../utils/adminFilterHelper');
    const rawVendorFilter = await getVendorQueryFilter(req.user);
    const vendorFilter = { isDeleted: { $ne: true }, ...rawVendorFilter };
    const bookingFilter = await getBookingQueryFilter(req.user);
    // Registration Trend period toggle — 'week' buckets by ISO week (%G-W%V, so a week never
    // splits across a year boundary the way a plain week-of-year number would), 'month' (default)
    // by calendar month.
    const trendPeriod = req.query.trendPeriod === 'week' ? 'week' : 'month';
    const trendDateFormat = trendPeriod === 'week' ? '%G-W%V' : '%Y-%m';
    const trendLimit = trendPeriod === 'week' ? 8 : 6;

    // Top vendors by revenue
    const topVendors = await Booking.aggregate([
      { $match: { status: BOOKING_STATUS.COMPLETED, ...bookingFilter } },
      {
        $group: {
          _id: '$vendorId',
          totalRevenue: { $sum: '$finalAmount' },
          bookingsCount: { $sum: 1 }
        }
      },
      { $sort: { totalRevenue: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'vendors',
          localField: '_id',
          foreignField: '_id',
          as: 'vendor'
        }
      },
      { $unwind: '$vendor' },
      {
        $project: {
          // Falls back to the vendor's personal name whenever businessName was never filled in
          // (several real vendor docs have it null) — the chart's Y-axis category label was
          // rendering blank for those rows otherwise.
          businessName: { $ifNull: ['$vendor.businessName', '$vendor.name'] },
          totalRevenue: 1,
          bookingsCount: 1,
          // The admin BarChart reads `bookingCount` (singular) — kept both spellings so this
          // endpoint's shape never silently drifts from what the chart actually renders again.
          bookingCount: '$bookingsCount'
        }
      }
    ]);

    // Total vendors count
    const totalVendors = await Vendor.countDocuments(vendorFilter);
    const totalBookings = await Booking.countDocuments(bookingFilter);

    // Registration trend — most recent N buckets (week or month, per trendPeriod above).
    // Sorting ascending then limiting (the old order) takes the OLDEST buckets once more data
    // than the limit ever exists, which would silently freeze this chart on the platform's
    // launch period forever; sort newest-first to pick the right window, then re-sort ascending
    // so the chart still reads left-to-right chronologically.
    const monthlyTrendDesc = await Vendor.aggregate([
      { $match: vendorFilter },
      {
        $group: {
          _id: { $dateToString: { format: trendDateFormat, date: '$createdAt' } },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } },
      { $limit: trendLimit }
    ]);
    const monthlyTrend = monthlyTrendDesc.slice().reverse();

    // Status distribution
    const statusDistribution = await Vendor.aggregate([
      { $match: vendorFilter },
      { $group: { _id: '$approvalStatus', count: { $sum: 1 } } }
    ]);

    // Category distribution
    const categoryDistribution = await Vendor.aggregate([
      { $match: vendorFilter },
      { $group: { _id: '$profession', count: { $sum: 1 } } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalVendors,
        totalBookings,
        topVendors,
        statusDistribution,
        categoryDistribution,
        monthlyTrend,
        trendPeriod
      }
    });
  } catch (error) {
    console.error('Vendor report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch vendor report' });
  }
};

/**
 * Get Worker Report Data
 */
exports.getWorkerReport = async (req, res) => {
  try {
    const { type } = req.query;

    const workerQueryMatch = { status: BOOKING_STATUS.COMPLETED, workerId: { $ne: null } };
    const availabilityQueryMatch = {};

    if (type === 'labour') {
      availabilityQueryMatch.vendorId = null;
    } else if (type === 'worker') {
      availabilityQueryMatch.vendorId = { $ne: null };
    }

    // Zone scoping — this report had none at all before. Bookings are scoped by their own
    // zoneId; workers are scoped by their own zoneId (inherited from the owning vendor).
    Object.assign(workerQueryMatch, await getBookingQueryFilter(req.user));
    Object.assign(availabilityQueryMatch, await getWorkerQueryFilter(req.user));

    // CITY ADMIN FILTER: Restrict to assigned cities
    const City = require('../../models/City');
    let cityMatch = {};
    if (req.user && (req.user.role === 'CITY_ADMIN' || req.userRole === 'CITY_ADMIN')) {
      if (req.user.assignedCities && req.user.assignedCities.length > 0) {
        const cities = await City.find({ _id: { $in: req.user.assignedCities } });
        const cityNames = cities.map(c => new RegExp(`^${c.name}$`, 'i'));
        cityMatch = { 'worker.address.city': { $in: cityNames } };
        availabilityQueryMatch['address.city'] = { $in: cityNames };
      }
    }

    // Top workers by jobs completed formatted as totalBookings / fullName
    const topWorkers = await Booking.aggregate([
      { $match: workerQueryMatch },
      {
        $group: {
          _id: '$workerId',
          completedJobs: { $sum: 1 },
          avgRating: { $avg: '$rating' }
        }
      },
      {
        $lookup: {
          from: 'workers',
          localField: '_id',
          foreignField: '_id',
          as: 'worker'
        }
      },
      { $unwind: '$worker' },
      {
        $match: {
          ...cityMatch,
          ...(type === 'labour' ? { 'worker.vendorId': null } : type === 'worker' ? { 'worker.vendorId': { $ne: null } } : {})
        }
      },
      { $sort: { completedJobs: -1 } },
      { $limit: 10 },
      {
        $project: {
          fullName: '$worker.name',
          totalBookings: '$completedJobs',
          phone: '$worker.phone',
          avgRating: 1
        }
      }
    ]);

    // Worker approval status distribution
    const statusDistribution = await Worker.aggregate([
      { $match: availabilityQueryMatch },
      { $group: { _id: { $ifNull: ['$approvalStatus', 'approved'] }, count: { $sum: 1 } } }
    ]);

    // Average rating distribution
    const ratingDistribution = await Booking.aggregate([
      { $match: { workerId: { $ne: null }, rating: { $exists: true, $ne: null } } },
      {
        $lookup: {
          from: 'workers',
          localField: 'workerId',
          foreignField: '_id',
          as: 'worker'
        }
      },
      { $unwind: '$worker' },
      { $match: cityMatch },
      { $group: { _id: { $floor: '$rating' }, count: { $sum: 1 } } },
      { $sort: { _id: -1 } }
    ]);

    // Fetch all workers and their booking aggregates
    const allWorkersData = await Worker.find(availabilityQueryMatch)
      .select('name phone vendorId status approvalStatus')
      .populate('vendorId', 'name businessName phone email')
      .lean();

    const workerIds = allWorkersData.map(w => w._id);

    const bookingStats = await Booking.aggregate([
      { $match: { workerId: { $in: workerIds }, status: BOOKING_STATUS.COMPLETED } },
      {
        $group: {
          _id: '$workerId',
          totalBookings: { $sum: 1 },
          avgRating: { $avg: '$rating' }
        }
      }
    ]);

    const statsMap = new Map(bookingStats.map(s => [s._id.toString(), s]));

    const allWorkersList = allWorkersData.map(worker => {
      const stats = statsMap.get(worker._id.toString()) || { totalBookings: 0, avgRating: 0 };
      const isActiveStatus = worker.status !== 'inactive' && worker.status !== 'suspended';
      const vendorObj = typeof worker.vendorId === 'object' ? worker.vendorId : null;
      return {
        _id: worker._id,
        name: worker.name,
        phone: worker.phone,
        association: vendorObj ? (vendorObj.name || vendorObj.businessName || 'Vendor-Linked') : 'Independent',
        vendorName: vendorObj ? (vendorObj.name || vendorObj.businessName) : null,
        vendorBusinessName: vendorObj ? vendorObj.businessName : null,
        totalBookings: stats.totalBookings,
        avgRating: stats.avgRating ? parseFloat(stats.avgRating.toFixed(2)) : 0,
        status: isActiveStatus ? 'Active' : 'Blocked'
      };
    });

    // Sort by bookings first, then name
    allWorkersList.sort((a, b) => b.totalBookings - a.totalBookings || a.name.localeCompare(b.name));

    res.status(200).json({
      success: true,
      data: {
        topWorkers,
        statusDistribution,
        ratingDistribution,
        allWorkers: allWorkersList
      }
    });
  } catch (error) {
    console.error('Worker report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch worker report' });
  }
};

const { getCityOnlyFilter } = require('../../utils/adminFilterHelper');

/**
 * Get Customer/User Report Data
 */
exports.getCustomerReport = async (req, res) => {
  try {
    const cityFilter = await getCityOnlyFilter(req.user);

    // Zone scoping — a customer has no static zoneId (they aren't tied to one place), so a
    // Zone Admin's customer view is "customers who have at least one booking in my zone",
    // derived via their Bookings rather than a field on User itself.
    const bookingZoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    let userFilter = { ...cityFilter };
    if (Object.keys(bookingZoneFilter).length > 0) {
      const zonedUserIds = await Booking.distinct('userId', bookingZoneFilter);
      userFilter._id = { $in: zonedUserIds };
    }

    const totalUsers = await User.countDocuments(userFilter);
    const totalBookings = await Booking.countDocuments(await getBookingQueryFilter(req.user));

    // User verification status distribution
    const verificationStatus = await User.aggregate([
      { $match: userFilter },
      {
        $group: {
          _id: {
            $cond: [
              { $and: ["$isPhoneVerified", "$isEmailVerified"] },
              "Fully Verified",
              {
                $cond: [
                  { $or: ["$isPhoneVerified", "$isEmailVerified"] },
                  "Partially Verified",
                  "Unverified"
                ]
              }
            ]
          },
          count: { $sum: 1 }
        }
      }
    ]);

    // Top users by bookings — zone/city scoping already happens via getBookingQueryFilter above
    // (Booking's own zoneId/address fields). A second match here used to re-filter on
    // 'user.address.city' — a field that doesn't exist on User (the real field is the plural
    // `addresses` array, each entry carrying its own city) — so with no city filter active
    // (e.g. Super Admin) it demanded a field that's never present on any user and silently
    // emptied this chart for everyone, city-scoped admin or not.
    const topUsers = await Booking.aggregate([
      { $match: await getBookingQueryFilter(req.user) },
      { $group: { _id: '$userId', bookingCount: { $sum: 1 }, totalSpent: { $sum: '$finalAmount' } } },
      { $sort: { bookingCount: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: false } },
      {
        $project: {
          name: { $ifNull: ['$user.name', 'Deleted User'] },
          bookingCount: 1,
          totalSpent: 1
        }
      }
    ]);

    // Monthly registration trend — zone-wise + overall. A user has no static zoneId (they aren't
    // tied to one place — see the comment above on bookingZoneFilter), so "zone" here is derived
    // the same way the rest of this codebase already treats it: matching a user's registered
    // address city against a Zone's name (identical to the address.city-vs-zone-name matching
    // getBookingQueryFilter does for scoping, above).
    // Registration Trend: Weekly, Monthly, Yearly new sign-ups over time (without zone breakdown)
    const trendPeriod = ['week', 'month', 'year'].includes(req.query.period) ? req.query.period : 'month';
    
    let dateFormat = '%Y-%m'; // default month
    let limitCount = 6;
    if (trendPeriod === 'week') {
      dateFormat = '%G-W%V';
      limitCount = 8;
    } else if (trendPeriod === 'year') {
      dateFormat = '%Y';
      limitCount = 5;
    }

    const trendDataDesc = await User.aggregate([
      { $match: userFilter },
      {
        $group: {
          _id: { $dateToString: { format: dateFormat, date: '$createdAt' } },
          total: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } },
      { $limit: limitCount }
    ]);

    const registrationTrend = trendDataDesc.reverse();

    // Growth — month-over-month new-user registration growth. The frontend previously showed a
    // hardcoded "8.2%" whenever this field was missing (it always was — this endpoint never sent
    // one), so the KPI card never actually reflected real signups. (`now` reused from the trend
    // calculation above.)
    const now = new Date();
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const [newUsersThisMonth, newUsersLastMonth] = await Promise.all([
      User.countDocuments({ ...userFilter, createdAt: { $gte: startOfThisMonth } }),
      User.countDocuments({ ...userFilter, createdAt: { $gte: startOfLastMonth, $lt: startOfThisMonth } })
    ]);
    const growth = newUsersLastMonth > 0
      ? parseFloat((((newUsersThisMonth - newUsersLastMonth) / newUsersLastMonth) * 100).toFixed(1))
      : (newUsersThisMonth > 0 ? 100 : 0);

    // Retention — same story as growth: the frontend's hardcoded "65%" fallback was the only
    // number anyone ever saw. Defined here as the repeat-customer rate: of everyone who has ever
    // booked, what share booked more than once — a plain, explainable metric an admin report can
    // compute directly from bookings without needing a cohort-tracking system.
    const bookingCountsPerUser = await Booking.aggregate([
      { $match: await getBookingQueryFilter(req.user) },
      { $group: { _id: '$userId', count: { $sum: 1 } } }
    ]);
    const usersWithBookings = bookingCountsPerUser.length;
    const repeatUsers = bookingCountsPerUser.filter((u) => u.count >= 2).length;
    const retentionRate = usersWithBookings > 0
      ? parseFloat(((repeatUsers / usersWithBookings) * 100).toFixed(1))
      : 0;

    res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalBookings,
        verificationStatus,
        topUsers,
        registrationTrend,
        trendPeriod,
        growth,
        retentionRate
      }
    });
  } catch (error) {
    console.error('Customer report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch customer report' });
  }
};

/**
 * Get Revenue Report Data
 */
exports.getRevenueReport = async (req, res) => {
  try {
    const { period = 'monthly' } = req.query;
    let groupFormat = '%Y-%m';
    if (period === 'daily') groupFormat = '%Y-%m-%d';
    else if (period === 'weekly') groupFormat = '%G-W%V';

    // Zone scoping
    const zoneFilter = await getBookingQueryFilter(req.user);

    const revenueTrendsRaw = await Booking.aggregate([
      { $match: { status: BOOKING_STATUS.COMPLETED, paymentStatus: { $in: PAID_PAYMENT_STATUSES }, ...zoneFilter } },
      {
        $group: {
          _id: { $dateToString: { format: groupFormat, date: '$completedAt' } },
          revenue: { $sum: '$finalAmount' },
          commission: { $sum: { $ifNull: ['$adminCommission', 0] } },
          bookings: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Fill continuous timeline so charts always render a proper trend curve
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    const getISOWeek = (date) => {
      const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
      const dayNum = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
      return `${d.getUTCFullYear()}-W${pad(weekNo)}`;
    };

    const trendsMap = new Map(revenueTrendsRaw.map(item => [item._id, item]));
    const now = new Date();
    const revenueTrends = [];

    if (period === 'daily') {
      // Past 14 days
      for (let i = 13; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        revenueTrends.push(trendsMap.get(key) || { _id: key, revenue: 0, commission: 0, bookings: 0 });
      }
    } else if (period === 'weekly') {
      // Past 8 ISO weeks
      for (let i = 7; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i * 7);
        const key = getISOWeek(d);
        revenueTrends.push(trendsMap.get(key) || { _id: key, revenue: 0, commission: 0, bookings: 0 });
      }
    } else {
      // Past 6 months
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
        revenueTrends.push(trendsMap.get(key) || { _id: key, revenue: 0, commission: 0, bookings: 0 });
      }
    }

    // Calculate date filter for revenueByService based on period / custom dates
    const serviceDateFilter = {};
    if (req.query.startDate || req.query.endDate) {
      serviceDateFilter.completedAt = {};
      if (req.query.startDate) serviceDateFilter.completedAt.$gte = new Date(req.query.startDate);
      if (req.query.endDate) {
        const end = new Date(req.query.endDate);
        end.setHours(23, 59, 59, 999);
        serviceDateFilter.completedAt.$lte = end;
      }
    } else if (period === 'daily') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      serviceDateFilter.completedAt = { $gte: startOfDay, $lte: endOfDay };
    } else if (period === 'weekly') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday of current week
      const startOfWeek = new Date(now.getFullYear(), now.getMonth(), diff, 0, 0, 0, 0);
      serviceDateFilter.completedAt = { $gte: startOfWeek, $lte: now };
    } else if (period === 'monthly') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      serviceDateFilter.completedAt = { $gte: startOfMonth, $lte: now };
    }

    // Revenue by service (filtered by selected period)
    const revenueByService = await Booking.aggregate([
      {
        $match: {
          status: BOOKING_STATUS.COMPLETED,
          paymentStatus: { $in: PAID_PAYMENT_STATUSES },
          ...serviceDateFilter,
          ...zoneFilter
        }
      },
      {
        $lookup: {
          from: 'userservices',
          localField: 'serviceId',
          foreignField: '_id',
          as: 'serviceObj'
        }
      },
      {
        $lookup: {
          from: 'subcategories',
          localField: 'subCategoryId',
          foreignField: '_id',
          as: 'subCatObj'
        }
      },
      {
        $group: {
          _id: {
            $ifNull: [
              { $arrayElemAt: ['$serviceObj.title', 0] },
              { $arrayElemAt: ['$subCatObj.title', 0] },
              '$serviceName',
              '$serviceCategory',
              'Other Services'
            ]
          },
          revenue: { $sum: { $ifNull: ['$finalAmount', '$totalAmount', 0] } },
          count: { $sum: 1 }
        }
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 }
    ]);

    res.status(200).json({
      success: true,
      data: {
        revenueTrends,
        revenueByService
      }
    });
  } catch (error) {
    console.error('Revenue report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch revenue report' });
  }
};
