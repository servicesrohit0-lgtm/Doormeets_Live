const Transaction = require('../../models/Transaction');
const Booking = require('../../models/Booking');
const VendorBill = require('../../models/VendorBill');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const { resolveTotalVendorPayoutBase, bookingServiceIds } = require('../../utils/pricingResolver');
const Worker = null; // Worker system removed
const PlatformEarning = require('../../models/PlatformEarning');
const { getBookingQueryFilter, getAdminFilterConfig, addScope } = require('../../utils/adminFilterHelper');

/**
 * Get all transactions with pagination and filtering
 */
const getAllTransactions = async (req, res) => {
  try {
    const { page = 1, limit = 10, search, status, type, entity } = req.query;

    // --- SPECIAL HANDLING FOR ADMIN REVENUE (Extract from Bookings) ---
    if (entity === 'admin') {
      const skip = (parseInt(page) - 1) * parseInt(limit);

      // Every revenue row comes from a completed booking, so there is nothing pending or failed to list
      if (status && status !== 'all' && status !== 'completed') {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: { total: 0, page: parseInt(page), limit: parseInt(limit), pages: 0 }
        });
      }

      // Build query for Bookings
      let bookingQuery = {
        status: { $in: ['COMPLETED', 'completed', 'paid', 'PAID'] } // Assuming revenue realized on completion
      };

      const bookingFilter = await getBookingQueryFilter(req.user);
      addScope(bookingQuery, bookingFilter);

      // Search filter
      if (search) {
        const searchRegex = new RegExp(search, 'i');
        const [users, vendors] = await Promise.all([
          User.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id'),
          Vendor.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id'),
        ]);

        bookingQuery.$or = [
          { bookingNumber: searchRegex },
          { userId: { $in: users.map(u => u._id) } },
          { vendorId: { $in: vendors.map(v => v._id) } }
        ];
      }

      // Helper to determine if we should include a specific type
      const shouldInclude = (t) => type === 'all' || type === t;

      // We fetch bookings first
      // Note: Pagination here applies to bookings, not rows, which might result in variable row counts per page
      // This is an acceptable trade-off for virtualizing the data
      const bookings = await Booking.find(bookingQuery)
        .select('bookingNumber createdAt completedAt updatedAt userId vendorId visitingCharges')
        .populate('userId', 'name email phone')
        .populate('vendorId', 'name email phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean();

      const totalBookings = await Booking.countDocuments(bookingQuery);

      // Transform bookings into virtual transactions
      let virtualTransactions = [];

      bookings.forEach(booking => {
        // We'll look up VendorBill data lazily below
      });

      // Fetch VendorBills for these bookings
      const bookingIds = bookings.map(b => b._id);
      const bills = await VendorBill.find({ bookingId: { $in: bookingIds }, status: 'paid' });
      const billMap = {};
      bills.forEach(b => { billMap[b.bookingId.toString()] = b; });

      bookings.forEach(booking => {
        const bill = billMap[booking._id.toString()];

        // 1. Company Revenue (from VendorBill)
        if (shouldInclude('commission') && bill && bill.companyRevenue > 0) {
          virtualTransactions.push({
            _id: `${booking._id}_comm`,
            referenceId: `REV-${booking.bookingNumber}`,
            bookingId: booking,
            userId: booking.userId,
            vendorId: booking.vendorId,
            type: 'commission',
            amount: bill.companyRevenue,
            status: 'completed',
            paymentMethod: 'system',
            createdAt: bill.paidAt || booking.completedAt || booking.updatedAt || booking.createdAt,
            description: `Company revenue for booking ${booking.bookingNumber}`
          });
        }

        // 2. GST (from VendorBill)
        if (shouldInclude('gst') && bill && bill.totalGST > 0) {
          virtualTransactions.push({
            _id: `${booking._id}_gst`,
            referenceId: `GST-${booking.bookingNumber}`,
            bookingId: booking,
            type: 'gst',
            amount: bill.totalGST,
            status: 'completed',
            paymentMethod: 'system',
            createdAt: bill.paidAt || booking.completedAt || booking.updatedAt || booking.createdAt,
            description: `GST for booking ${booking.bookingNumber}`
          });
        }

        // 3. Convenience Fee (Visiting Charges)
        if (shouldInclude('convenience_fee') && booking.visitingCharges > 0) {
          virtualTransactions.push({
            _id: `${booking._id}_conv`,
            referenceId: `FEE-${booking.bookingNumber}`,
            bookingId: booking,
            type: 'convenience_fee',
            amount: booking.visitingCharges,
            status: 'completed',
            paymentMethod: 'system',
            createdAt: booking.completedAt || booking.updatedAt || booking.createdAt,
            description: `Convenience Fee for booking ${booking.bookingNumber}`
          });
        }
      });

      return res.status(200).json({
        success: true,
        data: virtualTransactions,
        pagination: {
          total: totalBookings, // Note: This is total bookings, not total rows
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(totalBookings / parseInt(limit))
        }
      });

    }

    // --- STANDARD LOGIC FOR OTHERS (User, Vendor, Worker, All) ---
    const skip = (parseInt(page) - 1) * parseInt(limit);
    let query = {};

    // Apply status filter
    if (status && status !== 'all') {
      query.status = status;
    }

    // Apply type filter
    if (type && type !== 'all') {
      query.type = String(type).includes(',') ? { $in: String(type).split(',') } : type;
    }

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    // Apply entity filter
    if (entity) {
      if (entity === 'user') {
        query.$or = [
          { userId: { $ne: null } },
          { type: 'cash_collected' },
          { type: 'payment' }
        ];
      } else if (entity === 'vendor') {
        query.vendorId = { $ne: null };
      } else if (entity === 'worker') {
        query.workerId = { $ne: null };
      }
    }

    // Apply search filter (Transaction ID, Order ID, or Customer/Vendor/Worker Name/Email)
    if (search) {
      const searchRegex = new RegExp(search, 'i');

      // We need to find matching users, vendors, workers and bookings first
      const [users, vendors, workers, bookings] = await Promise.all([
        User.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id'),
        Vendor.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id'),
        // `Worker` is null (worker system removed, see the top of this file) — calling .find on it
        // threw a TypeError, so EVERY search on this endpoint returned 500. Skip the lookup.
        Worker ? Worker.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id') : Promise.resolve([]),
        Booking.find({ bookingNumber: searchRegex }).select('_id')
      ]);

      const userIds = users.map(u => u._id);
      const vendorIds = vendors.map(v => v._id);
      const workerIds = workers.map(w => w._id);
      const bookingIds = bookings.map(b => b._id);

      // Find bookings where the USER matches the search (for indirect transactions like cash_collected)
      const userBookingIds = await Booking.find({ userId: { $in: userIds } }).select('_id');
      const allBookingIds = [...bookingIds, ...userBookingIds.map(b => b._id)];

      query.$or = [
        { referenceId: searchRegex },
        { userId: { $in: userIds } },
        { vendorId: { $in: vendorIds } },
        { workerId: { $in: workerIds } },
        { bookingId: { $in: allBookingIds } }
      ];

      // If it looks like an ObjectId, search by ID too
      if (search.match(/^[0-9a-fA-F]{24}$/)) {
        query.$or.push({ _id: search });
      }
    }

    const transactions = await Transaction.find(query)
      .populate('userId', 'name email phone')
      .populate('vendorId', 'name email phone businessName')
      .populate('workerId', 'name email phone')
      .populate({
        path: 'bookingId',
        select: 'bookingNumber userId',
        populate: {
          path: 'userId',
          select: 'name email phone'
        }
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Transaction.countDocuments(query);

    res.status(200).json({
      success: true,
      data: transactions,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all transactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transactions'
    });
  }
};

/**
 * Get transaction statistics for dashboard
 */
const getTransactionStats = async (req, res) => {
  try {
    const { entity } = req.query;

    // --- SPECIAL HANDLING FOR ADMIN REVENUE (Extract from Bookings) ---
    if (entity === 'admin') {
      const config = await getAdminFilterConfig(req.user);
      if (config.isCityAdmin) {
        return res.status(200).json({
          success: true,
          data: { totalRevenue: 0, totalCommission: 0, totalGST: 0, totalVendorEarnings: 0, netRevenue: 0 }
        });
      }

      const stats = await PlatformEarning.aggregate([
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$totalRevenue' },
            totalCommission: { $sum: '$platformCommission' },
            totalGST: { $sum: '$totalGST' },
            totalVendorEarnings: { $sum: '$vendorEarnings' }
          }
        }
      ]);

      const data = stats[0] || { totalRevenue: 0, totalCommission: 0, totalGST: 0, totalVendorEarnings: 0 };

      return res.status(200).json({
        success: true,
        data: {
          totalRevenue: data.totalRevenue,
          totalCommission: data.totalCommission,
          totalGST: data.totalGST,
          totalVendorEarnings: data.totalVendorEarnings,
          netRevenue: data.totalCommission
        }
      });
    }

    // --- STANDARD LOGIC FOR OTHERS ---
    let matchQuery = {
      status: 'completed',
      type: { $in: ['credit', 'debit', 'refund', 'commission', 'cash_collected', 'payment'] }
    };

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(matchQuery, bookingFilter);

    // Apply entity filter
    if (entity) {
      if (entity === 'user') matchQuery.userId = { $ne: null };
      if (entity === 'vendor') matchQuery.vendorId = { $ne: null };
      if (entity === 'worker') matchQuery.workerId = { $ne: null };
    }

    // We count 'completed' transactions for revenue
    const revenueStats = await Transaction.aggregate([
      {
        $match: matchQuery
      },
      {
        $group: {
          _id: null,
          totalRevenue: {
            $sum: {
              $cond: [{ $in: ['$type', ['credit', 'commission', 'cash_collected', 'payment', 'platform_fee', 'convenience_fee', 'gst', 'penalty', 'tds_deduction']] }, '$amount', 0]
            }
          },
          totalRefunds: {
            $sum: {
              $cond: [{ $in: ['$type', ['refund', 'withdrawal']] }, '$amount', 0] // Withdrawal is not exactly refund but money out
            }
          }
        }
      }
    ]);

    const stats = revenueStats[0] || { totalRevenue: 0, totalRefunds: 0 };
    const netRevenue = stats.totalRevenue - stats.totalRefunds;

    // Calculate dynamic tax totals
    let totalGST = 0;
    let totalCGST = 0;
    let totalSGST = 0;

    try {
      const bookingQuery = {
        status: { $in: ['COMPLETED', 'completed', 'paid', 'PAID'] }
      };
      const bookingFilter = await getBookingQueryFilter(req.user);
      addScope(bookingQuery, bookingFilter);

      const bookingsForTaxes = await Booking.find(bookingQuery)
        .select('finalAmount basePrice serviceId cityId brandId vendorId vendorShare vendorBillId')
        .populate('vendorId', 'level vendorType')
        .lean();

      const serviceIds = Array.from(new Set(bookingsForTaxes.flatMap(bookingServiceIds)));
      const PricingConfig = require('../../models/PricingConfig');
      const pricings = await PricingConfig.find({ serviceId: { $in: serviceIds } });

      // Vendor's own SGST/CGST is driven by their registration type (Settings.
      // vendorTaxRatesByType), exactly like every real settlement path — the flat 2.5%/2.5% this
      // no-bill fallback estimate used before ignored that entirely, so a report full of
      // registered/composite vendors (different configured rates) still showed the unregistered
      // default for all of them.
      const Settings = require('../../models/Settings');
      const { getVendorTaxPercents } = require('../../services/commissionService');
      const settingsForTax = await Settings.findOne({ type: 'global' }).lean();

      const pricingMap = {};
      pricings.forEach(p => {
        const sId = p.serviceId.toString();
        if (!pricingMap[sId]) pricingMap[sId] = [];
        pricingMap[sId].push(p);
      });

      // A completed booking with a VendorBill already carries the real, per-vendor-type cascade
      // (SGST/CGST driven by Settings.vendorTaxRatesByType, not a flat 2.5%) — see
      // completeSelfJob/processBookingCompletion in commissionService.js. Preferring it here,
      // same as getEarningsBreakdown below already does, keeps these summary cards from
      // silently disagreeing with the money actually moved and the per-booking breakdown.
      const VendorBill = require('../../models/VendorBill');
      const billIds = bookingsForTaxes.map(b => b.vendorBillId).filter(Boolean);
      const bills = billIds.length > 0 ? await VendorBill.find({ _id: { $in: billIds } }).select('vendorServiceSgst vendorServiceCgst adminMarginGst').lean() : [];
      const billMap = {};
      bills.forEach(b => { billMap[b._id.toString()] = b; });

      bookingsForTaxes.forEach(booking => {
        const bill = booking.vendorBillId ? billMap[booking.vendorBillId.toString()] : null;
        if (bill) {
          const vendorSgstAmount = bill.vendorServiceSgst || 0;
          const vendorCgstAmount = bill.vendorServiceCgst || 0;
          totalGST += (bill.adminMarginGst || 0) + vendorSgstAmount + vendorCgstAmount;
          totalCGST += vendorCgstAmount;
          totalSGST += vendorSgstAmount;
          return;
        }

        // No bill (e.g. booking still mid-flow, or predates VendorBill tracking) — fall back to
        // the legacy PricingConfig-based estimate.
        const sId = booking.serviceId ? booking.serviceId.toString() : '';
        const list = bookingServiceIds(booking).flatMap((id) => pricingMap[id] || []);
        // Same zone/variant-aware selection the payout engine uses, so this report reflects
        // the row the booking was actually settled against. Summed across every distinct booked
        // variant (resolveTotalVendorPayoutBase) rather than one resolved row × the whole
        // booking's quantity, which silently dropped every service beyond the first one matched
        // whenever a booking bundled several different services/variants together.
        const resolvedPayout = resolveTotalVendorPayoutBase(list, booking);
        const pricing = resolvedPayout.pricing;
        let vPayoutBase = resolvedPayout.totalPayoutBase;

        const cp = Number(booking.finalAmount || booking.basePrice || 0);

        const gstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const { sgstPct: vSgstPct, cgstPct: vCgstPct } = getVendorTaxPercents(booking.vendorId?.vendorType, settingsForTax);
        // platformCommission is the field real bookings are actually settled against in
        // services/commissionService.js — read the same one here so this report can't
        // disagree with the money that was actually moved.
        const pCommPct = pricing ? Number(pricing.platformCommission ?? 0) : 0;

        if (vPayoutBase === 0 && booking.vendorShare > 0) {
           const deductionMultiplier = 1 - ((pCommPct + vSgstPct + vCgstPct) / 100);
           vPayoutBase = deductionMultiplier > 0 ? (booking.vendorShare / deductionMultiplier) : booking.vendorShare;
        }

        const adminGrossShare = Math.max(0, cp - vPayoutBase);
        const platformGstAmount = adminGrossShare * (gstPct / 100);
        const vendorSgstAmount = vPayoutBase * (vSgstPct / 100);
        const vendorCgstAmount = vPayoutBase * (vCgstPct / 100);

        totalGST += (platformGstAmount + vendorSgstAmount + vendorCgstAmount);
        totalCGST += vendorCgstAmount;
        totalSGST += vendorSgstAmount;
      });
    } catch (taxErr) {
      console.error('Error calculating dynamic tax stats:', taxErr);
    }

    // Lead-acceptance-fee revenue (Transaction.type 'booking_acceptance' — see acceptBooking in
    // vendorBookingController.js) is deliberately kept out of the standard revenue/refund
    // aggregate above (its type isn't in matchQuery's $in list), since it isn't a
    // customer-facing payment at all — it's the credits a vendor spends to accept a lead. Summed
    // separately here so admin can see it as its own line rather than buried inside/absent from
    // Total Revenue.
    let totalDeductions = 0;
    let deductionCount = 0;
    try {
      const deductionMatch = { status: 'completed', type: 'booking_acceptance' };
      addScope(deductionMatch, bookingFilter);
      const deductionStats = await Transaction.aggregate([
        { $match: deductionMatch },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }
      ]);
      totalDeductions = deductionStats[0]?.total || 0;
      deductionCount = deductionStats[0]?.count || 0;
    } catch (deductionErr) {
      console.error('Error calculating deduction stats:', deductionErr);
    }

    // Lead fees currently frozen (held for accepted bookings, not yet returned) — not revenue.
    let totalFrozen = 0;
    try {
      const LeadFeeHold = require('../../models/LeadFeeHold');
      const frozenAgg = await LeadFeeHold.aggregate([
        { $match: { status: 'held' } },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }
      ]);
      totalFrozen = frozenAgg[0]?.total || 0;
      var frozenCount = frozenAgg[0]?.count || 0;
    } catch (frozenErr) {
      console.error('Error calculating frozen lead fee stats:', frozenErr);
    }

    res.status(200).json({
      success: true,
      data: {
        totalRevenue: stats.totalRevenue,
        totalRefunds: stats.totalRefunds,
        netRevenue,
        totalGST,
        totalCGST,
        totalSGST,
        totalDeductions,
        deductionCount,
        totalFrozen,
        frozenCount: frozenCount || 0
      }
    });

  } catch (error) {
    console.error('Get transaction stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transaction statistics'
    });
  }
};

const getEarningsBreakdown = async (req, res) => {
  try {
    const { page = 1, limit = 10, search, taxType, vendorId } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // 1. Build Query for Bookings
    let bookingQuery = {
      status: { $in: ['COMPLETED', 'completed', 'paid', 'PAID'] }
    };

    if (vendorId && vendorId !== 'all') {
      bookingQuery.vendorId = vendorId;
    }

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(bookingQuery, bookingFilter);

    if (search) {
      const searchRegex = new RegExp(search, 'i');
      const [users, vendors] = await Promise.all([
        User.find({ $or: [{ name: searchRegex }, { email: searchRegex }] }).select('_id'),
        Vendor.find({ $or: [{ name: searchRegex }, { email: searchRegex }, { businessName: searchRegex }] }).select('_id')
      ]);
      bookingQuery.$or = [
        { bookingNumber: searchRegex },
        { userId: { $in: users.map(u => u._id) } },
        { vendorId: { $in: vendors.map(v => v._id) } }
      ];
    }

    const bookings = await Booking.find(bookingQuery)
      .select('bookingNumber createdAt userId vendorId finalAmount basePrice serviceId cityId brandId completedAt updatedAt serviceName serviceCategory vendorShare adminCommission vendorBillId')
      .populate('userId', 'name email phone')
      .populate('vendorId', 'name email phone businessName level currentLevel vendorType')
      .sort({ createdAt: -1 })
      .lean();

    // Batch-load VendorBills for bookings that have one (i.e. the vendor added on-site
    // services/parts). A bill is the authoritative, already-cascaded breakdown for that
    // booking — including add-ons — so it's preferred over recomputing from PricingConfig
    // alone, which has no idea an add-on was ever added.
    const VendorBill = require('../../models/VendorBill');
    const billIds = bookings.map(b => b.vendorBillId).filter(Boolean);
    const bills = billIds.length > 0 ? await VendorBill.find({ _id: { $in: billIds } }).lean() : [];
    const billMap = {};
    bills.forEach(b => { billMap[b._id.toString()] = b; });

    // 2. Fetch Settings for dynamic Level Names & PricingConfigs in batch
    const Settings = require('../../models/Settings');
    const settingsDoc = await Settings.findOne({ type: 'global' }).lean();
    const l1Name = settingsDoc?.levelConfig?.L1?.name || 'Level 1 (Expert)';
    const l2Name = settingsDoc?.levelConfig?.L2?.name || 'Level 2 (Professional)';
    const l3Name = settingsDoc?.levelConfig?.L3?.name || 'Level 3 (Beginner)';

    const serviceIds = Array.from(new Set(bookings.flatMap(bookingServiceIds)));
    const PricingConfig = require('../../models/PricingConfig');
    const pricings = await PricingConfig.find({ serviceId: { $in: serviceIds } });
    
    // Map serviceId -> pricingConfigs
    const pricingMap = {};
    pricings.forEach(p => {
      const sId = p.serviceId.toString();
      if (!pricingMap[sId]) pricingMap[sId] = [];
      pricingMap[sId].push(p);
    });

    const breakdownData = [];

    bookings.forEach(booking => {
      // Bill-based path: an add-on (extra service or part) was added on site. The bill already
      // settled every line — original service AND every add-on — through the full cascade, so
      // use it directly instead of recomputing from a single PricingConfig row that has no idea
      // an add-on exists.
      const bill = booking.vendorBillId ? billMap[booking.vendorBillId.toString()] : null;
      if (bill) {
        const row = {
          _id: booking._id,
          bookingId: booking._id,
          bookingNumber: booking.bookingNumber,
          createdAt: booking.completedAt || booking.updatedAt || booking.createdAt,
          user: booking.userId,
          vendor: booking.vendorId,
          serviceName: booking.serviceName || 'General Service',
          serviceCategory: booking.serviceCategory || 'Service',
          customerPay: bill.grandTotal,
          vendorPayoutBase: parseFloat(((bill.vendorServiceEarning || 0) + (bill.vendorServiceSgst || 0) + (bill.vendorServiceCgst || 0) + (bill.platformCommissionAmount || 0) + (bill.levelCommissionAmount || 0)).toFixed(2)),

          // What the platform actually keeps of this booking: grandTotal − vendorTotalEarning.
          //
          // This used to read bill.adminMarginGross, which is only the margin on the SERVICE
          // lines. It excludes the platform's share of parts (grandTotal includes parts, but
          // the vendor is paid only partsPayoutPercentage of them), visiting charges, transport
          // and the platform half of any instant-booking fee. On a booking made largely of
          // parts and charges that produced a ₹0 admin margin next to a large Customer Pay,
          // because the two columns were measured on different bases.
          adminGrossShare: bill.companyRevenue !== undefined && bill.companyRevenue !== null
            ? bill.companyRevenue
            : (bill.adminMarginGross || 0),

          // Net of the platform's own GST. Only the service-line margin carries that GST
          // (adminMarginGst); parts GST is charged to the customer and accounted separately in
          // partsGST, so it is not deducted again here.
          adminTaxableEarning: parseFloat((
            (bill.companyRevenue !== undefined && bill.companyRevenue !== null
              ? bill.companyRevenue
              : (bill.adminMarginGross || 0)) - (bill.adminMarginGst || 0)
          ).toFixed(2)),

          // Taxes
          platformGstAmount: bill.adminMarginGst || 0,
          vendorSgstAmount: bill.vendorServiceSgst || 0,
          vendorCgstAmount: bill.vendorServiceCgst || 0,
          partsGstAmount: 0,
          totalGstCalculated: parseFloat(((bill.adminMarginGst || 0) + (bill.vendorServiceSgst || 0) + (bill.vendorServiceCgst || 0)).toFixed(2)),

          // Commissions
          platformCommissionAmount: bill.platformCommissionAmount || 0,
          levelCommissionAmount: bill.levelCommissionAmount || 0,
          totalCommissionEarned: parseFloat(((bill.platformCommissionAmount || 0) + (bill.levelCommissionAmount || 0)).toFixed(2)),
          netVendorPayout: bill.vendorTotalEarning || 0,
          vendorLevel: (() => {
            const raw = booking.vendorId ? (booking.vendorId.currentLevel || booking.vendorId.level || 'L3') : 'L3';
            const str = String(raw).toUpperCase();
            if (str.includes('2')) return l2Name;
            if (str.includes('3')) return l3Name;
            return l1Name;
          })(),

          // Add-on breakdown — the specific numbers this report didn't show before: what was
          // originally booked vs what got added on site, and the total vendor+admin profit.
          hasAddon: true,
          totalServiceCharge: bill.totalServiceCharge || 0,
          totalAddonCharge: bill.totalAddonCharge || 0,
          vendorProfit: bill.vendorTotalEarning || 0,
          adminProfit: bill.adminMarginNet || 0
        };

        if (taxType && taxType !== 'all') {
          if (taxType === 'gst' && row.platformGstAmount <= 0) return;
          if (taxType === 'cgst' && row.vendorCgstAmount <= 0) return;
          if (taxType === 'sgst' && row.vendorSgstAmount <= 0) return;
          // "Vendor Tax Withheld" GST Overview card = vendorServiceSgst + vendorServiceCgst
          // combined — either one being present qualifies the booking for that card's drill-down.
          if (taxType === 'vendor_withheld' && row.vendorSgstAmount <= 0 && row.vendorCgstAmount <= 0) return;
        }

        breakdownData.push(row);
        return;
      }

      const sId = booking.serviceId ? booking.serviceId.toString() : '';
      const list = bookingServiceIds(booking).flatMap((id) => pricingMap[id] || []);
      // Same zone/variant-aware selection the payout engine uses. Summed across every distinct
      // booked variant (resolveTotalVendorPayoutBase), not one resolved row × the whole
      // booking's quantity — see its own doc comment for why that silently dropped every
      // service beyond the first one matched.
      const resolvedPayout = resolveTotalVendorPayoutBase(list, booking);
      const pricing = resolvedPayout.pricing;

      // Calculations
      const cp = Number(booking.finalAmount || booking.basePrice || 0);
      let vPayoutBase = resolvedPayout.totalPayoutBase;
      
      const gstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
      // Vendor's own SGST/CGST is driven by their registration type (Settings.
      // vendorTaxRatesByType) — same source real settlement reads, not a flat 2.5%/2.5% blind to
      // whether this vendor is registered/unregistered/composite.
      const { getVendorTaxPercents } = require('../../services/commissionService');
      const { sgstPct: vSgstPct, cgstPct: vCgstPct } = getVendorTaxPercents(booking.vendorId?.vendorType, settingsDoc);
      // platformCommission is the field real bookings are actually settled against in
      // services/commissionService.js — read the same one here so this report can't
      // disagree with the money that was actually moved.
      const pCommPct = pricing ? Number(pricing.platformCommission ?? 0) : 0;

      // Determine level commission based on vendor level (L1/L2/L3). currentLevel is the
      // field commissionService.js actually reads at booking completion — `level` is a
      // different (training) field and would silently pick the wrong commission tier.
      let lCommPct = 0;
      if (booking.vendorId) {
        const vendorLevel = String(booking.vendorId.currentLevel || booking.vendorId.level || 'L3').toUpperCase();
        if (vendorLevel === 'L1') lCommPct = pricing ? Number(pricing.l1Commission ?? 0) : 0;
        else if (vendorLevel === 'L2') lCommPct = pricing ? Number(pricing.l2Commission ?? 0) : 0;
        else lCommPct = pricing ? Number(pricing.l3Commission ?? 0) : 0;
      }

      if (vPayoutBase === 0 && booking.vendorShare > 0) {
         const deductionMultiplier = 1 - ((pCommPct + vSgstPct + vCgstPct + lCommPct) / 100);
         vPayoutBase = deductionMultiplier > 0 ? (booking.vendorShare / deductionMultiplier) : booking.vendorShare;
      }

      // Math
      const adminGrossShare = Math.max(0, cp - vPayoutBase);
      const platformGstAmount = adminGrossShare * (gstPct / 100);
      const adminTaxableEarning = adminGrossShare - platformGstAmount;

      const vendorSgstAmount = vPayoutBase * (vSgstPct / 100);
      const vendorCgstAmount = vPayoutBase * (vCgstPct / 100);

      const platformCommissionAmount = vPayoutBase * (pCommPct / 100);
      // Level commission is charged on what's left of the vendor's base AFTER sgst/cgst/
      // platform commission are already taken out — same cascading order commissionService.js
      // uses for the real payout. Computing it off the raw vPayoutBase (as before) understated
      // the deduction and disagreed with what actually landed in the vendor's wallet.
      const levelCommissionBasis = Math.max(0, vPayoutBase - vendorSgstAmount - vendorCgstAmount - platformCommissionAmount);
      const levelCommissionAmount = levelCommissionBasis * (lCommPct / 100);
      const totalCommissionEarned = platformCommissionAmount + levelCommissionAmount;
      const netVendorPayout = Math.max(0, levelCommissionBasis - levelCommissionAmount);

      const totalGstCalculated = platformGstAmount + vendorSgstAmount + vendorCgstAmount;

      const row = {
        _id: booking._id,
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        createdAt: booking.completedAt || booking.updatedAt || booking.createdAt,
        user: booking.userId,
        vendor: booking.vendorId,
        serviceName: booking.serviceName || 'General Service',
        serviceCategory: booking.serviceCategory || 'Service',
        customerPay: cp,
        vendorPayoutBase: vPayoutBase,
        adminGrossShare,
        adminTaxableEarning,
        
        // Taxes
        platformGstAmount,
        vendorSgstAmount,
        vendorCgstAmount,
        // Parts GST only ever exists on a VendorBill (a vendor added a part/custom item on
        // site) — a booking with no bill at all never had any, so it's always 0 here.
        partsGstAmount: 0,
        totalGstCalculated,

        // Commissions
        platformCommissionAmount,
        levelCommissionAmount,
        totalCommissionEarned,
        netVendorPayout,
        vendorLevel: (() => {
          const raw = booking.vendorId ? (booking.vendorId.level || booking.vendorId.training?.assignedLevel || '1') : '1';
          const str = String(raw).toUpperCase();
          if (str.includes('2') || str.includes('L2')) return l2Name;
          if (str.includes('3') || str.includes('L3')) return l3Name;
          return l1Name;
        })(),

        // Same shape as the bill-based rows above, so the admin table doesn't need to branch —
        // no add-on here, so the whole booking is "service charge" and nothing is "add-on".
        hasAddon: false,
        totalServiceCharge: cp,
        totalAddonCharge: 0,
        vendorProfit: netVendorPayout,
        adminProfit: adminTaxableEarning
      };

      // Filter by taxType if specified
      if (taxType && taxType !== 'all') {
        if (taxType === 'gst' && platformGstAmount <= 0) return;
        if (taxType === 'cgst' && vendorCgstAmount <= 0) return;
        if (taxType === 'sgst' && vendorSgstAmount <= 0) return;
        if (taxType === 'parts') return; // no-bill bookings never carry parts GST
        if (taxType === 'vendor_withheld' && vendorSgstAmount <= 0 && vendorCgstAmount <= 0) return;
      }

      breakdownData.push(row);
    });

    const total = breakdownData.length;
    const paginatedData = breakdownData.slice(skip, skip + parseInt(limit));

    res.status(200).json({
      success: true,
      data: paginatedData,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit))
      }
    });

  } catch (error) {
    console.error('Error fetching earnings breakdown:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch earnings breakdown data' });
  }
};

/**
 * Platform-wide GST, one card per source, plus a grand total.
 *
 * Every GST-bearing money flow in this codebase (confirmed by reading every place `gst`/`GST`
 * is computed — Plan/SubscriptionPlan charge no tax at all, so vendor subscriptions aren't a
 * source):
 *   - vendorTaxWithheld: vendor's own SGST+CGST on their booking payout (service+add-ons+instant
 *     +min-cart, all already cascaded onto VendorBill.vendorServiceSgst/Cgst) — the platform only
 *     withholds this for remittance; it is the vendor's liability, not platform profit.
 *   - platformMarginGst: admin's own GST on their margin (VendorBill.adminMarginGst) — real
 *     platform tax liability.
 *   - partsGst: GST on parts/custom items (VendorBill.partsGST) — customer-paid, kept by admin.
 *   - creditPurchaseGst: GST vendors pay on top of a credit package's price
 *     (CreditTransaction.gstAmount) — charged for real at checkout (purchaseCredits) but was
 *     never persisted/reported anywhere before now.
 * Same bill-preferred, PricingConfig-fallback logic getTransactionStats already uses for its
 * "Total GST" card, kept separate here rather than forced into a shared helper so this endpoint
 * can't accidentally regress that already-verified one.
 */
const getGstOverview = async (req, res) => {
  try {
    const bookingQuery = {
      status: { $in: ['COMPLETED', 'completed', 'paid', 'PAID'] }
    };
    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(bookingQuery, bookingFilter);

    const bookingsForTaxes = await Booking.find(bookingQuery)
      .select('finalAmount basePrice serviceId cityId brandId vendorId vendorShare vendorBillId')
      .populate('vendorId', 'level vendorType')
      .lean();

    const serviceIds = Array.from(new Set(bookingsForTaxes.flatMap(bookingServiceIds)));
    const PricingConfig = require('../../models/PricingConfig');
    const pricings = await PricingConfig.find({ serviceId: { $in: serviceIds } });
    const pricingMap = {};
    pricings.forEach(p => {
      const sId = p.serviceId.toString();
      if (!pricingMap[sId]) pricingMap[sId] = [];
      pricingMap[sId].push(p);
    });

    // Vendor's own SGST/CGST is driven by their registration type (Settings.
    // vendorTaxRatesByType), same source real settlement reads — not a flat 2.5%/2.5% blind to
    // whether this vendor is registered/unregistered/composite.
    const { getVendorTaxPercents } = require('../../services/commissionService');
    const Settings = require('../../models/Settings');
    const settingsForTax = await Settings.findOne({ type: 'global' }).lean();

    const billIds = bookingsForTaxes.map(b => b.vendorBillId).filter(Boolean);
    const bills = billIds.length > 0
      ? await VendorBill.find({ _id: { $in: billIds } }).select('vendorServiceSgst vendorServiceCgst adminMarginGst').lean()
      : [];
    const billMap = {};
    bills.forEach(b => { billMap[b._id.toString()] = b; });

    let vendorTaxWithheld = 0;
    let platformMarginGst = 0;

    bookingsForTaxes.forEach(booking => {
      const bill = booking.vendorBillId ? billMap[booking.vendorBillId.toString()] : null;
      if (bill) {
        vendorTaxWithheld += (bill.vendorServiceSgst || 0) + (bill.vendorServiceCgst || 0);
        platformMarginGst += (bill.adminMarginGst || 0);
        return;
      }

      // No bill yet (still mid-flow, or predates VendorBill tracking) — same PricingConfig
      // fallback estimate getTransactionStats uses, summed across every distinct booked variant.
      const sId = booking.serviceId ? booking.serviceId.toString() : '';
      const list = bookingServiceIds(booking).flatMap((id) => pricingMap[id] || []);
      const resolvedPayout = resolveTotalVendorPayoutBase(list, booking);
      const pricing = resolvedPayout.pricing;
      let vPayoutBase = resolvedPayout.totalPayoutBase;
      const { sgstPct: vSgstPct, cgstPct: vCgstPct } = getVendorTaxPercents(booking.vendorId?.vendorType, settingsForTax);
      const pCommPct = pricing ? Number(pricing.platformCommission ?? 0) : 0;
      const gstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;

      if (vPayoutBase === 0 && booking.vendorShare > 0) {
        const deductionMultiplier = 1 - ((pCommPct + vSgstPct + vCgstPct) / 100);
        vPayoutBase = deductionMultiplier > 0 ? (booking.vendorShare / deductionMultiplier) : booking.vendorShare;
      }

      const cp = Number(booking.finalAmount || booking.basePrice || 0);
      const adminGrossShare = Math.max(0, cp - vPayoutBase);
      vendorTaxWithheld += vPayoutBase * ((vSgstPct + vCgstPct) / 100);
      platformMarginGst += adminGrossShare * (gstPct / 100);
    });

    const CreditTransaction = require('../../models/CreditTransaction');
    const creditGstAgg = await CreditTransaction.aggregate([
      { $match: { type: 'purchase' } },
      { $group: { _id: null, total: { $sum: '$gstAmount' } } }
    ]);
    const creditPurchaseGst = creditGstAgg[0]?.total || 0;

    const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
    vendorTaxWithheld = r2(vendorTaxWithheld);
    platformMarginGst = r2(platformMarginGst);

    res.status(200).json({
      success: true,
      data: {
        vendorTaxWithheld,
        platformMarginGst,
        partsGst: 0,
        creditPurchaseGst: r2(creditPurchaseGst),
        overallGst: r2(vendorTaxWithheld + platformMarginGst + creditPurchaseGst)
      }
    });
  } catch (error) {
    console.error('Error fetching GST overview:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch GST overview' });
  }
};

module.exports = {
  getAllTransactions,
  getTransactionStats,
  getEarningsBreakdown,
  getGstOverview
};
