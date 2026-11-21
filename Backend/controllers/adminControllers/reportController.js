const Booking = require('../../models/Booking');
const VendorBill = require('../../models/VendorBill');
const Settlement = require('../../models/Settlement');
const Vendor = require('../../models/Vendor');
const User = require('../../models/User');
const Settings = require('../../models/Settings');
const PlatformEarning = require('../../models/PlatformEarning');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../../utils/constants');
const { splitBookingMoney } = require('../../utils/bookingMoneySplit');
const {
  getVendorQueryFilter,
  getBookingQueryFilter,
  getAggregateMatchFilter,
  getAdminFilterConfig, addScope } = require('../../utils/adminFilterHelper');

/**
 * Get Financial Dashboard Overview
 * Quick stats for the top cards
 */
const getFinanceOverview = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter string for PlatformEarning Model (YYYY-MM-DD)
    const dateFilter = {};
    if (startDate && endDate) {
      // Create strings like '2026-03-01' from the ISO formats
      const startStr = new Date(startDate).toISOString().split('T')[0];
      const endStr = new Date(endDate).toISOString().split('T')[0];
      dateFilter.date = { $gte: startStr, $lte: endStr };
    }

    // 1. Fetch Aggregated Revenue Data INSTANTLY from the new Model
    const revenueDocs = await PlatformEarning.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: null,
          totalTransactionValue: { $sum: '$totalRevenue' },
          totalPlatformRevenue: { $sum: '$platformCommission' },
          totalVendorEarnings: { $sum: '$vendorEarnings' },
          totalTaxCollected: { $sum: '$totalGST' },
          totalTDSCollected: { $sum: '$totalTDS' },
          count: { $sum: '$totalBookings' },
          totalSettlementReceived: { $sum: '$totalSettlementReceived' },
          totalAmountPaidToVendors: { $sum: '$totalAmountPaidToVendors' }
        }
      }
    ]);

    let revenueStats = revenueDocs[0] || {
      totalTransactionValue: 0,
      totalPlatformRevenue: 0,
      totalVendorEarnings: 0,
      totalTaxCollected: 0,
      totalTDSCollected: 0,
      count: 0,
      totalSettlementReceived: 0,
      totalAmountPaidToVendors: 0
    };

    // Grab the live "Pending" snapshot from the latest today record to avoid manual calc
    const todayStr = new Date().toISOString().split('T')[0];
    const latestSnapshot = await PlatformEarning.findOne({ date: todayStr });

    // Mount the extra stats securely
    revenueStats.totalPendingSettlement = latestSnapshot?.totalPendingSettlement || 0;
    revenueStats.totalPendingPayout = latestSnapshot?.totalPendingAmountToVendors || 0;

    // Admin Auth Checks
    const config = await getAdminFilterConfig(req.user);
    if (config.isCityAdmin) {
      // If CITY_ADMIN, they shouldn't see global platform snapshots
      revenueStats = { totalTransactionValue: 0, totalPlatformRevenue: 0, totalVendorEarnings: 0, totalTaxCollected: 0, totalTDSCollected: 0, count: 0, totalSettlementReceived: 0, totalAmountPaidToVendors: 0, totalPendingSettlement: 0, totalPendingPayout: 0 };
    }

    const bookingMatch = await getAggregateMatchFilter(req.user, 'booking');

    // 2. Pending Settlements (What we owe vendors)
    const pendingSettlements = await Settlement.aggregate([
      {
        $match: {
          ...bookingMatch,
          status: 'PENDING'
        }
      },
      {
        $group: {
          _id: null,
          totalPendingAmount: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      }
    ]);

    // 3. Payment Method Breakdown (Keep this based on Booking model)
    const methodRange = istRange(startDate, endDate);
    const paymentMethods = await Booking.aggregate([
      {
        $match: {
          ...bookingMatch,
          status: BOOKING_STATUS.COMPLETED,
          ...(methodRange ? { completedAt: { $gte: methodRange.from, $lte: methodRange.to } } : {})
        }
      },
      {
        $group: {
          _id: '$paymentMethod',
          count: { $sum: 1 },
          amount: { $sum: '$finalAmount' }
        }
      }
    ]);

    // 4. Daily Revenue Trend (last 30 days) from optimized model
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const thirtyDaysStr = thirtyDaysAgo.toISOString().split('T')[0];

    const dailyRevenue = await PlatformEarning.find({ date: { $gte: thirtyDaysStr } })
      .select('date totalRevenue platformCommission')
      .sort({ date: 1 })
      .lean();

    const formattedDaily = dailyRevenue.map(d => ({
      _id: d.date,
      revenue: d.totalRevenue,
      commission: d.platformCommission
    }));

    res.status(200).json({
      success: true,
      data: {
        revenue: revenueStats,
        pendingSettlements: pendingSettlements[0] || { totalPendingAmount: 0, count: 0 },
        paymentMethods,
        dailyRevenue: config.isCityAdmin ? [] : formattedDaily
      }
    });

  } catch (error) {
    console.error('Finance overview error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch finance overview' });
  }
};

/**
 * Get Payment Transactions (Main Report)
 * Detailed transaction log
 */
// The report's dates are the admin's calendar days in IST: 20 Oct to 20 Nov means 00:00 on the 20th to 23:59:59 on the
// 20th (IST) whatever time zone the server runs in. (They used to be parsed in the server's zone, so on a UTC server the
// range was shifted by 5½ hours.)
const istRange = (startDate, endDate) => {
  const ok = (v) => /^\d{4}-\d{2}-\d{2}/.test(String(v || ''));
  if (!ok(startDate) || !ok(endDate)) return null;
  const from = new Date(`${String(startDate).slice(0, 10)}T00:00:00.000+05:30`);
  const to = new Date(`${String(endDate).slice(0, 10)}T23:59:59.999+05:30`);
  return Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) ? null : { from, to };
};
const istText = (d) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '') : '');
const money2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Get Payment Transactions (Main Report)
 *
 * One row per booking whose money has come in: COMPLETED and PAID. The date range is the BOOKING date (the day it was
 * booked), so a booking made on 31 Oct is in the 1-31 Oct report even if the work was finished on 1 Nov; the completion
 * date is its own column. (`?dateBy=completed` filters on the completion date instead.) Cancelled, unpaid and
 * still-running bookings are not transactions and are left out.
 *
 * What the customer paid is split into five parts that ALWAYS add up to the amount:
 *   platformEarning  the platform's profit, after its own tax          (the remainder: amount - the other three)
 *   platformTax      the GST the platform pays on its margin           (booking.adminMarginGst)
 *   vendorEarning    the vendor's profit, after the vendor's taxes     (booking.vendorShare = the vendor's net payout)
 *   vendorTax        the SGST + CGST charged to the vendor             (booking.taxBreakdown.vendor.taxPaid)
 *   tds              the TDS (u/s 194-O) withheld from the vendor's profit on this booking (booking.vendorTds)
 *   amount           = platformEarning + platformTax + vendorEarning + vendorTax + tds
 * gstNo is the customer's GST number if they gave one on the booking, else null.
 * The totals cover EVERY row of the date range (not just the page on screen) and the CSV has every row.
 */
const getPaymentTransactions = async (req, res) => {
  try {
    const { startDate, endDate, paymentMethod, status, page = 1, limit = 50, format = 'json', dateBy = 'booking' } = req.query;
    const { PAID_PAYMENT_STATUSES } = require('../../utils/constants');

    const query = { status: status || BOOKING_STATUS.COMPLETED };
    if (!status) query.paymentStatus = { $in: PAID_PAYMENT_STATUSES };
    const range = istRange(startDate, endDate);
    if (range) query[dateBy === 'completed' ? 'completedAt' : 'createdAt'] = { $gte: range.from, $lte: range.to };
    if (paymentMethod) query.paymentMethod = paymentMethod;

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    const SELECT = 'bookingNumber finalAmount paymentMethod paymentStatus status createdAt completedAt razorpayPaymentId vendorBillId vendorId userId serviceId vendorShare adminCommission adminMarginGst taxBreakdown vendorTds userGstNumber originalAmount basePrice penalty promoDiscountAmount voucherDiscountAmount loyaltyDiscountAmount';
    const rowsOf = async (bookings) => {
      const bills = await VendorBill.find({ bookingId: { $in: bookings.map((b) => b._id) } }).lean();
      const billMap = {};
      bills.forEach((b) => { billMap[b.bookingId.toString()] = b; });
      return bookings.map((b) => {
        const bill = billMap[b._id.toString()];
        const vendorObj = b.vendorId;
        const vName = vendorObj ? (vendorObj.name?.trim() || vendorObj.businessName?.trim()) : null;
        const vPhone = vendorObj?.phone?.trim();
        const vendorDisplay = vendorObj ? (vName || (vPhone ? `Vendor ${vPhone}` : 'Vendor')) : 'Unassigned';
        const { amount, platformEarning, platformTax, vendorEarning, vendorTax, tds, check } = splitBookingMoney(b, bill);
        return {
          date: b.createdAt,
          completedOn: b.completedAt || null,
          bookingNumber: b.bookingNumber,
          service: b.serviceId?.title || 'N/A',
          customer: b.userId?.name || 'Guest',
          vendor: vendorDisplay,
          amount,
          platformEarning,
          platformTax,
          vendorEarning,
          vendorTax,
          tds,
          gstNo: b.userGstNumber || null,
          billCheck: check,
          paymentMethod: b.paymentMethod || 'N/A',
          paymentStatus: b.paymentStatus || 'N/A',
          bookingStatus: b.status,
          transactionId: b.razorpayPaymentId || '-'
        };
      });
    };
    const populated = (q) => q
      .populate('userId', 'name phone')
      .populate('vendorId', 'name businessName phone')
      .populate('serviceId', 'title')
      .select(SELECT);

    // totals: every row of the range, not only the page on screen
    const totalCount = await Booking.countDocuments(query);
    const everyRow = await rowsOf(await populated(Booking.find(query).sort({ createdAt: -1 }).limit(50000)).lean());
    const totalsResult = everyRow.reduce((acc, row) => {
      acc.totalAmount += row.amount;
      acc.totalPlatformEarning += row.platformEarning;
      acc.totalPlatformTax += row.platformTax;
      acc.totalVendorEarning += row.vendorEarning;
      acc.totalVendorTax += row.vendorTax;
      acc.totalTds += row.tds;
      return acc;
    }, { totalAmount: 0, totalPlatformEarning: 0, totalPlatformTax: 0, totalVendorEarning: 0, totalVendorTax: 0, totalTds: 0 });
    Object.keys(totalsResult).forEach((k) => { totalsResult[k] = money2(totalsResult[k]); });
    totalsResult.transactions = totalCount;
    totalsResult.needsAttention = everyRow.filter((r) => r.billCheck !== 'OK').length; // bookings whose bill does not add up
    // older names, kept so nothing that still reads them breaks
    totalsResult.totalCommission = totalsResult.totalPlatformEarning;
    totalsResult.totalVendorEarnings = totalsResult.totalVendorEarning;
    totalsResult.totalTax = money2(totalsResult.totalPlatformTax + totalsResult.totalVendorTax);

    if (format === 'csv') {
      // the whole range, dates as readable IST text, a totals line at the end
      const csvRows = everyRow.map((r) => ({ ...r, date: istText(r.date), completedOn: istText(r.completedOn) }));
      if (csvRows.length) {
        csvRows.push({ date: 'TOTAL', completedOn: '', bookingNumber: `${csvRows.length} bookings`, service: '', customer: '', vendor: '', amount: totalsResult.totalAmount, platformEarning: totalsResult.totalPlatformEarning, platformTax: totalsResult.totalPlatformTax, vendorEarning: totalsResult.totalVendorEarning, vendorTax: totalsResult.totalVendorTax, tds: totalsResult.totalTds, gstNo: '', billCheck: '', paymentMethod: '', paymentStatus: '', bookingStatus: '', transactionId: '' });
      }
      return sendCSV(res, csvRows, 'payment_transactions');
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const reportData = everyRow.slice(skip, skip + parseInt(limit, 10));

    res.status(200).json({
      success: true,
      data: reportData,
      totals: totalsResult,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total: totalCount,
        pages: Math.max(1, Math.ceil(totalCount / parseInt(limit, 10)))
      }
    });

  } catch (error) {
    console.error('Payment transactions error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch payment transactions' });
  }
};

/**
 * TDS register (Admin > TDS): every rupee of TDS withheld from vendors, so it can be deposited and filed.
 *   Booking       1% (Settings.tdsPercentage) of the vendor's profit after SGST / CGST / commissions, taken when the booking completes
 *   Painting job  the same, taken from the vendor's earning when the painting job is settled
 *   Withdrawal    TDS taken when a vendor withdraws (Settings.tdsWithdrawalPercentage; 0 = off)
 * Dated by the day it was deducted (completion / settlement / approval), in IST.
 *   GET /api/admin/payments/tds?startDate&endDate[&source=booking|painting|withdrawal][&view=vendor][&format=csv]
 */
const getTdsRegister = async (req, res) => {
  try {
    const { startDate, endDate, source, view = 'detail', format = 'json' } = req.query;
    const range = istRange(startDate, endDate);
    const PaintingJob = require('../../models/PaintingJob');
    const Withdrawal = require('../../models/Withdrawal');
    const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
    const bookingFilter = await getBookingQueryFilter(req.user);
    const rows = [];
    const vendorInfo = (v) => ({ vendor: v ? (v.name?.trim() || v.businessName?.trim() || `Vendor ${v.phone || ''}`.trim()) : 'Unassigned', vendorPhone: v?.phone || '', vendorPan: v?.pan?.number || null });

    if (!source || source === 'booking') {
      const q = { vendorTds: { $gt: 0 } };
      if (range) q.completedAt = { $gte: range.from, $lte: range.to };
      addScope(q, bookingFilter);
      const bookings = await Booking.find(q).populate('vendorId', 'name businessName phone pan').select('bookingNumber completedAt finalAmount vendorTds tdsPercentage tdsBase userGstNumber vendorId serviceName').sort({ completedAt: -1 }).limit(50000).lean();
      bookings.forEach((b) => rows.push({ date: b.completedAt, source: 'Booking', reference: b.bookingNumber, ...vendorInfo(b.vendorId), service: b.serviceName || '', bookingAmount: money2(b.finalAmount), tdsBase: money2(b.tdsBase), tdsRate: b.tdsPercentage || 0, tds: money2(b.vendorTds), customerGstNo: b.userGstNumber || null, _vendorId: String(b.vendorId?._id || '') }));
    }
    if (!source || source === 'painting') {
      const jq = { 'payout.settled': true, 'payout.vendorTds': { $gt: 0 } };
      if (range) jq['payout.settledAt'] = { $gte: range.from, $lte: range.to };
      const zf = await getZoneMatchFilter(req.user, 'zoneId');
      Object.assign(jq, zf);
      const jobs = await PaintingJob.find(jq).populate('vendorId', 'name businessName phone pan').select('jobNumber totalAmount payout vendorId').limit(50000).lean();
      jobs.forEach((j) => rows.push({ date: j.payout.settledAt, source: 'Painting job', reference: j.jobNumber, ...vendorInfo(j.vendorId), service: 'Painting', bookingAmount: money2(j.totalAmount), tdsBase: money2(j.payout.vendorNetBeforeTds), tdsRate: j.payout.vendorNetBeforeTds ? money2((j.payout.vendorTds / j.payout.vendorNetBeforeTds) * 100) : 0, tds: money2(j.payout.vendorTds), customerGstNo: null, _vendorId: String(j.vendorId?._id || '') }));
    }
    if (!source || source === 'withdrawal') {
      const wq = { status: 'approved', tdsAmount: { $gt: 0 } };
      if (range) wq.processedDate = { $gte: range.from, $lte: range.to };
      const ws = await Withdrawal.find(wq).populate('vendorId', 'name businessName phone pan').select('amount tdsAmount tdsRate processedDate vendorId').limit(50000).lean();
      ws.forEach((w) => rows.push({ date: w.processedDate, source: 'Withdrawal', reference: 'Withdrawal', ...vendorInfo(w.vendorId), service: '', bookingAmount: money2(w.amount), tdsBase: money2(w.amount), tdsRate: w.tdsRate || 0, tds: money2(w.tdsAmount), customerGstNo: null, _vendorId: String(w.vendorId?._id || '') }));
    }
    rows.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    const bySource = {};
    rows.forEach((r) => { bySource[r.source] = money2((bySource[r.source] || 0) + r.tds); });
    const vendors = new Map();
    rows.forEach((r) => {
      const v = vendors.get(r._vendorId) || { vendor: r.vendor, vendorPhone: r.vendorPhone, vendorPan: r.vendorPan, entries: 0, tdsBase: 0, tds: 0 };
      v.entries += 1; v.tdsBase = money2(v.tdsBase + r.tdsBase); v.tds = money2(v.tds + r.tds); vendors.set(r._vendorId, v);
    });
    const vendorRows = [...vendors.values()].sort((a, b) => b.tds - a.tds);
    // service-wise: how much TDS each service has produced, and the vendor profit it was cut from
    const services = new Map();
    rows.forEach((r) => {
      const name = (r.service || (r.source === 'Withdrawal' ? 'Old withdrawals' : 'Other')).trim() || 'Other';
      const v = services.get(name) || { service: name, entries: 0, bookingAmount: 0, tdsBase: 0, tds: 0 };
      v.entries += 1; v.bookingAmount = money2(v.bookingAmount + (Number(r.bookingAmount) || 0)); v.tdsBase = money2(v.tdsBase + r.tdsBase); v.tds = money2(v.tds + r.tds); services.set(name, v);
    });
    const serviceRows = [...services.values()].sort((a, b) => b.tds - a.tds);
    const totals = { totalTds: money2(rows.reduce((t, r) => t + r.tds, 0)), totalBase: money2(rows.reduce((t, r) => t + r.tdsBase, 0)), entries: rows.length, vendors: vendorRows.length, services: serviceRows.length, bySource };

    if (format === 'csv') {
      if (view === 'service') {
        const out = serviceRows.map((v) => ({ service: v.service, entries: v.entries, bookingAmount: v.bookingAmount, vendorProfit: v.tdsBase, tds: v.tds }));
        if (out.length) out.push({ service: 'TOTAL', entries: totals.entries, bookingAmount: money2(serviceRows.reduce((t, v) => t + v.bookingAmount, 0)), vendorProfit: totals.totalBase, tds: totals.totalTds });
        return sendCSV(res, out, 'tds_service_wise');
      }
      if (view === 'vendor') {
        const out = vendorRows.map((v) => ({ vendor: v.vendor, vendorPhone: v.vendorPhone, vendorPan: v.vendorPan, entries: v.entries, tdsBase: v.tdsBase, tds: v.tds }));
        if (out.length) out.push({ vendor: 'TOTAL', vendorPhone: '', vendorPan: '', entries: totals.entries, tdsBase: totals.totalBase, tds: totals.totalTds });
        return sendCSV(res, out, 'tds_vendor_wise');
      }
      const out = rows.map(({ _vendorId, ...r }) => ({ ...r, date: istText(r.date) }));
      if (out.length) out.push({ date: 'TOTAL', source: '', reference: `${out.length} entries`, vendor: '', vendorPhone: '', vendorPan: '', service: '', bookingAmount: '', tdsBase: totals.totalBase, tdsRate: '', tds: totals.totalTds, customerGstNo: '' });
      return sendCSV(res, out, 'tds_register');
    }
    res.status(200).json({ success: true, data: view === 'service' ? serviceRows : view === 'vendor' ? vendorRows : rows.map(({ _vendorId, ...r }) => r), totals });
  } catch (error) {
    console.error('TDS register error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the TDS report' });
  }
};

/**
 * Get GSTR-1 Style Report (Sales)
 * Uses global GST Settings (Common GST)
 */
const getGSTRReport = async (req, res) => {
  try {
    const { startDate, endDate, format = 'json' } = req.query;

    // Fetch global GST setting
    const settings = await Settings.findOne({ type: 'global' });
    const gstRate = settings?.serviceGstPercentage || 18; // Default 18% if not set

    // CGST/SGST split logic implies 50-50 split of the total GST rate
    const halfRate = gstRate / 2;

    const query = {
      status: BOOKING_STATUS.COMPLETED
    };

    if (startDate && endDate) {
      query.completedAt = {
        $gte: (istRange(startDate, endDate) || {}).from || new Date(startDate),
        $lte: (istRange(startDate, endDate) || {}).to || new Date(new Date(endDate).setHours(23, 59, 59, 999))
      };
    }

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    // Fetch bills alongside bookings for GST data
    const bookings = await Booking.find(query)
      .populate('userId', 'name phone')
      .select('bookingNumber finalAmount completedAt paymentMethod address vendorBillId')
      .sort({ completedAt: -1 })
      .lean();

    // Get VendorBills for these bookings
    const billBookingIds = bookings.map(b => b._id);
    const gstBills = await VendorBill.find({ bookingId: { $in: billBookingIds } }).lean();
    const gstBillMap = {};
    gstBills.forEach(b => { gstBillMap[b.bookingId.toString()] = b; });

    // Map to GSTR format
    const reportData = bookings.map(b => {
      const bill = gstBillMap[b._id.toString()];

      // Use VendorBill GST data if available, otherwise fallback
      let taxAmount = bill?.totalGST || 0;
      let taxableValue = (bill?.totalServiceBase || 0) + (bill?.totalPartsBase || 0);

      // Fallback if no bill exists
      if (!bill && b.finalAmount > 0) {
        taxAmount = b.finalAmount * (gstRate / 100);
        taxableValue = b.finalAmount - taxAmount;
      }

      return {
        invoiceDate: b.completedAt ? new Date(b.completedAt).toISOString().split('T')[0] : '',
        invoiceNumber: b.bookingNumber,
        customerName: b.userId?.name || 'Guest',
        placeOfSupply: b.address?.state || 'Madhya Pradesh',
        hsnSac: '9988',
        taxableValue: parseFloat(taxableValue.toFixed(2)),
        gstRate: `${gstRate}%`,
        cgst: parseFloat((taxAmount / 2).toFixed(2)),
        sgst: parseFloat((taxAmount / 2).toFixed(2)),
        igst: 0,
        totalTax: parseFloat(taxAmount.toFixed(2)),
        invoiceValue: bill?.grandTotal || b.finalAmount,
        paymentMode: b.paymentMethod
      };
    });

    // Summary totals
    const summary = reportData.reduce((acc, row) => {
      acc.totalTaxableValue += row.taxableValue;
      acc.totalCGST += row.cgst;
      acc.totalSGST += row.sgst;
      acc.totalIGST += row.igst;
      acc.totalTax += row.totalTax;
      acc.totalInvoiceValue += row.invoiceValue;
      return acc;
    }, { totalTaxableValue: 0, totalCGST: 0, totalSGST: 0, totalIGST: 0, totalTax: 0, totalInvoiceValue: 0 });

    if (format === 'csv') {
      return sendCSV(res, reportData, 'gstr1_sales_report');
    }

    res.status(200).json({
      success: true,
      data: reportData,
      summary
    });

  } catch (error) {
    console.error('GSTR report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate GSTR report' });
  }
};

/**
 * Get TDS Report
 * Uses global TDS Settings from Admin
 */
const getTDSReport = async (req, res) => {
  try {
    const { startDate, endDate, format = 'json' } = req.query;

    // Fetch TDS setting
    const settings = await Settings.findOne({ type: 'global' });
    const tdsRate = settings?.tdsPercentage || 1; // Default 1% if not set

    const query = {
      status: BOOKING_STATUS.COMPLETED,
      vendorId: { $ne: null }
    };

    if (startDate && endDate) {
      query.completedAt = {
        $gte: (istRange(startDate, endDate) || {}).from || new Date(startDate),
        $lte: (istRange(startDate, endDate) || {}).to || new Date(new Date(endDate).setHours(23, 59, 59, 999))
      };
    }

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    // Group by Vendor for the period
    const vendorStats = await Booking.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$vendorId',
          grossSales: { $sum: '$finalAmount' },
          bookingCount: { $sum: 1 }
        }
      },
      {
        $lookup: {
          from: 'vendors',
          localField: '_id',
          foreignField: '_id',
          as: 'vendor'
        }
      },
      { $unwind: '$vendor' },
      { $sort: { grossSales: -1 } }
    ]);

    const reportData = vendorStats.map(v => {
      const vendorObj = v.vendor || {};
      const name = (vendorObj.name || vendorObj.businessName || '').trim();
      const phone = (vendorObj.phone || '').trim();
      const vendorId = v._id?.toString();

      let displayName = name;
      if (!displayName) {
        if (phone) displayName = `Vendor ${phone}`;
        else if (vendorId) displayName = `Vendor #${vendorId.slice(-6)}`;
        else displayName = 'Vendor (Unknown)';
      }

      const rawPan = vendorObj.panNumber || (typeof vendorObj.pan === 'object' ? vendorObj.pan?.number : vendorObj.pan);
      const panString = (typeof rawPan === 'string' && rawPan.trim()) ? rawPan.trim() : 'Not Provided';

      return {
        vendorId: vendorId || '',
        vendorName: displayName,
        vendorPhone: phone || 'N/A',
        panNumber: panString,
        grossSales: v.grossSales || 0,
        tdsRate: tdsRate,
        tdsAmount: Number(((v.grossSales || 0) * (tdsRate / 100)).toFixed(2)),
        bookingCount: v.bookingCount || 0
      };
    });

    // Summary
    const summary = reportData.reduce((acc, row) => {
      acc.totalGrossSales += row.grossSales;
      acc.totalTDS += row.tdsAmount;
      acc.vendorCount++;
      return acc;
    }, { totalGrossSales: 0, totalTDS: 0, vendorCount: 0 });

    if (format === 'csv') {
      return sendCSV(res, reportData, 'tds_report_admin');
    }

    res.status(200).json({
      success: true,
      data: reportData,
      summary
    });

  } catch (error) {
    console.error('TDS report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate TDS report' });
  }
};

/**
 * Get Cash Collected Report (formerly COD Reconciliation)
 * Track Cash Collected by Vendor vs Commission Owed
 */
const getCODReport = async (req, res) => {
  try {
    const { startDate, endDate, format = 'json' } = req.query;

    const dateFilter = {};
    if (startDate && endDate) {
      dateFilter.status = BOOKING_STATUS.COMPLETED; // Ensure completed
      // We can use completedAt or cashCollectedAt
      dateFilter.completedAt = {
        $gte: (istRange(startDate, endDate) || {}).from || new Date(startDate),
        $lte: (istRange(startDate, endDate) || {}).to || new Date(new Date(endDate).setHours(23, 59, 59, 999))
      };
    }

    const vendorQueryFilter = await getVendorQueryFilter(req.user);

    // Get all vendors (even if blocked/unapproved, as they might owe money)
    const vendors = await Vendor.find(vendorQueryFilter)
      .select('name businessName phone walletBalance')
      .lean();

    // For each vendor, calculate their cash-related bookings
    const reportData = await Promise.all(vendors.map(async (v) => {
      // Build match query
      const matchQuery = {
        vendorId: v._id,
        $or: [
          { cashCollected: true },
          { paymentMethod: { $in: ['pay_at_home', 'cash', 'COD', 'cod'] } }
        ],
        status: BOOKING_STATUS.COMPLETED
      };

      // Add date filter if present
      if (startDate && endDate) {
        matchQuery.completedAt = dateFilter.completedAt;
      }

      const cashBookings = await Booking.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: null,
            totalCashCollected: { $sum: '$finalAmount' },
            count: { $sum: 1 }
          }
        }
      ]);

      // Get company revenue from VendorBills for these cash bookings
      const vendorBillStats = await VendorBill.aggregate([
        { $match: { vendorId: v._id, status: 'paid' } },
        {
          $group: {
            _id: null,
            platformCommission: { $sum: '$companyRevenue' }
          }
        }
      ]);

      const cashData = cashBookings[0] || { totalCashCollected: 0, count: 0 };
      const billData = vendorBillStats[0] || { platformCommission: 0 };

      // Outstanding dues = Commission they owe platform (if negative wallet, they owe)
      const outstandingDues = v.walletBalance < 0 ? Math.abs(v.walletBalance) : 0;
      const riskLevel = outstandingDues > 5000 ? 'HIGH' : (outstandingDues > 1000 ? 'MEDIUM' : 'LOW');

      return {
        vendorName: v.name || v.businessName || 'Unknown',
        phone: v.phone,
        totalCashCollected: cashData.totalCashCollected,
        platformCommissionDue: billData.platformCommission,
        cashBookingCount: cashData.count,
        walletBalance: v.walletBalance, // Current live wallet status
        outstandingDues,
        riskLevel
      };
    }));

    // Filter to show only vendors with cash dealings or outstanding dues
    const filteredData = reportData.filter(r => r.totalCashCollected > 0 || r.outstandingDues > 0);

    // Sort by outstanding dues (highest first)
    filteredData.sort((a, b) => b.outstandingDues - a.outstandingDues);

    // Summary
    const summary = filteredData.reduce((acc, row) => {
      acc.totalCashCollected += row.totalCashCollected;
      acc.totalOutstandingDues += row.outstandingDues;
      if (row.riskLevel === 'HIGH') acc.highRiskCount++;
      return acc;
    }, { totalCashCollected: 0, totalOutstandingDues: 0, highRiskCount: 0 });

    if (format === 'csv') {
      return sendCSV(res, filteredData, 'cash_collected_report');
    }

    res.status(200).json({
      success: true,
      data: filteredData,
      summary
    });

  } catch (error) {
    console.error('Cash collected report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate cash report' });
  }
};

/**
 * Get Revenue Breakdown
 */
const getRevenueBreakdown = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const dateFilter = {};
    if (startDate && endDate) {
      dateFilter.completedAt = {
        $gte: (istRange(startDate, endDate) || {}).from || new Date(startDate),
        $lte: (istRange(startDate, endDate) || {}).to || new Date(new Date(endDate).setHours(23, 59, 59, 999))
      };
    }

    // Revenue by Service Category — use VendorBill with lookup
    const billDateFilter = {};
    if (startDate && endDate) {
      billDateFilter.paidAt = {
        $gte: (istRange(startDate, endDate) || {}).from || new Date(startDate),
        $lte: (istRange(startDate, endDate) || {}).to || new Date(new Date(endDate).setHours(23, 59, 59, 999))
      };
    }

    const bookingMatch = await getAggregateMatchFilter(req.user, 'booking');

    const byService = await VendorBill.aggregate([
      {
        $match: {
          ...billDateFilter,
          status: 'paid'
        }
      },
      {
        $lookup: {
          from: 'bookings',
          localField: 'bookingId',
          foreignField: '_id',
          as: 'booking'
        }
      },
      { $unwind: { path: '$booking', preserveNullAndEmptyArrays: false } },
      { $match: { 'booking.vendorId': bookingMatch.$or ? { $in: bookingMatch.$or[1].vendorId.$in } : { $exists: true } } },
      {
        $lookup: {
          from: 'services',
          localField: 'booking.serviceId',
          foreignField: '_id',
          as: 'service'
        }
      },
      { $unwind: { path: '$service', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: '$service.title',
          revenue: { $sum: '$grandTotal' },
          commission: { $sum: '$companyRevenue' },
          count: { $sum: 1 }
        }
      },
      { $sort: { revenue: -1 } }
    ]);

    // Revenue by Payment Method
    const byPaymentMethod = await VendorBill.aggregate([
      {
        $match: {
          ...billDateFilter,
          status: 'paid'
        }
      },
      {
        $lookup: {
          from: 'bookings',
          localField: 'bookingId',
          foreignField: '_id',
          as: 'booking'
        }
      },
      { $unwind: { path: '$booking', preserveNullAndEmptyArrays: false } },
      { $match: { 'booking.vendorId': bookingMatch.$or ? { $in: bookingMatch.$or[1].vendorId.$in } : { $exists: true } } },
      {
        $group: {
          _id: '$booking.paymentMethod',
          revenue: { $sum: '$grandTotal' },
          commission: { $sum: '$companyRevenue' },
          count: { $sum: 1 }
        }
      }
    ]);

    // Revenue by City/State
    const byLocation = await VendorBill.aggregate([
      {
        $match: {
          ...billDateFilter,
          status: 'paid'
        }
      },
      {
        $lookup: {
          from: 'bookings',
          localField: 'bookingId',
          foreignField: '_id',
          as: 'booking'
        }
      },
      { $unwind: { path: '$booking', preserveNullAndEmptyArrays: false } },
      { $match: { 'booking.vendorId': bookingMatch.$or ? { $in: bookingMatch.$or[1].vendorId.$in } : { $exists: true } } },
      {
        $group: {
          _id: '$booking.address.city',
          revenue: { $sum: '$grandTotal' },
          commission: { $sum: '$companyRevenue' },
          count: { $sum: 1 }
        }
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 }
    ]);

    res.status(200).json({
      success: true,
      data: {
        byService,
        byPaymentMethod,
        byLocation
      }
    });

  } catch (error) {
    console.error('Revenue breakdown error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch revenue breakdown' });
  }
};

/**
 * Monthly Financial Report — Promo-aware
 * ────────────────────────────────────────
 * Unlike getFinanceOverview/getRevenueReport (which lean on the PlatformEarning daily-rollup
 * model, or a rough 20% commission estimate), this reads the actual stored per-booking fields
 * directly, since those are the only place promo/platform-profit figures live. Built as its own
 * additive endpoint rather than touching the PlatformEarning pipeline.
 * GET /api/admin/reports/monthly-promo?months=6
 */
const getMonthlyPromoReport = async (req, res) => {
  try {
    const monthsBack = Math.min(24, Math.max(1, parseInt(req.query.months) || 6));
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - (monthsBack - 1));
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);

    const bookingMatch = await getBookingQueryFilter(req.user);

    const monthly = await Booking.aggregate([
      {
        $match: {
          ...bookingMatch,
          status: BOOKING_STATUS.COMPLETED,
          completedAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$completedAt' } },
          totalRevenue: { $sum: '$finalAmount' },
          vendorPayout: { $sum: '$vendorShare' },
          platformCommission: { $sum: '$platformCommission' },
          promoExpense: { $sum: '$promoDiscountAmount' },
          netPlatformProfit: { $sum: { $ifNull: ['$platformProfit', '$adminMarginNet'] } },
          gstCollected: { $sum: '$tax' },
          ordersWithPromo: { $sum: { $cond: ['$promoApplied', 1, 0] } },
          ordersWithoutPromo: { $sum: { $cond: ['$promoApplied', 0, 1] } },
          totalOrders: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } },
      {
        $project: {
          _id: 0,
          month: '$_id',
          totalRevenue: { $round: ['$totalRevenue', 2] },
          vendorPayout: { $round: ['$vendorPayout', 2] },
          platformCommission: { $round: ['$platformCommission', 2] },
          promoExpense: { $round: ['$promoExpense', 2] },
          netPlatformProfit: { $round: ['$netPlatformProfit', 2] },
          gstCollected: { $round: ['$gstCollected', 2] },
          ordersWithPromo: 1,
          ordersWithoutPromo: 1,
          totalOrders: 1
        }
      }
    ]);

    res.status(200).json({ success: true, data: monthly });
  } catch (error) {
    console.error('Monthly promo report error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch monthly promo report' });
  }
};

/**
 * Helper to send CSV
 */
const sendCSV = (res, data, filename) => {
  if (!data || data.length === 0) {
    res.header('Content-Type', 'text/csv');
    res.header('Content-Disposition', `attachment; filename="${filename}_${Date.now()}.csv"`);
    return res.send('No data available');
  }

  const headers = Object.keys(data[0]);
  const csvRows = [];

  // Header row
  csvRows.push(headers.join(','));

  // Data rows
  data.forEach(row => {
    const values = headers.map(header => {
      const val = row[header] !== undefined ? row[header] : '';
      return `"${String(val).replace(/"/g, '""')}"`;
    });
    csvRows.push(values.join(','));
  });

  const csvString = csvRows.join('\n');

  res.header('Content-Type', 'text/csv');
  res.header('Content-Disposition', `attachment; filename="${filename}_${Date.now()}.csv"`);
  res.send(csvString);
};

module.exports = {
  getFinanceOverview,
  getPaymentTransactions,
  getGSTRReport,
  getTDSReport,
  getTdsRegister,
  getCODReport,
  getRevenueBreakdown,
  getMonthlyPromoReport
};
