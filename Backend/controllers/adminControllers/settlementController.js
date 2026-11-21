const Vendor = require('../../models/Vendor');
const Transaction = require('../../models/Transaction');
const Settlement = require('../../models/Settlement');
const Withdrawal = require('../../models/Withdrawal');
const mongoose = require('mongoose');
const { recordSettlement, recordWithdrawal } = require('../../services/earningTrackerService');
const { getVendorQueryFilter, getBookingQueryFilter, addScope } = require('../../utils/adminFilterHelper');

/**
 * Get all vendors with their wallet balances
 */
const getVendorBalances = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, filterDue } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    let matchQuery = { approvalStatus: 'approved' };
    if (search) {
      matchQuery.$or = [
        { name: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } }
      ];
    }

    // If filtering by vendors who owe money
    if (filterDue === 'true') {
      matchQuery = { 'wallet.dues': { $gt: 0 }, isDeleted: { $ne: true } };
    }

    const adminFilter = await getVendorQueryFilter(req.user);
    addScope(matchQuery, adminFilter);

    const vendors = await Vendor.find(matchQuery)
      .select('name businessName phone email wallet profilePhoto')
      .sort({ 'wallet.dues': -1 }) // Highest dues first
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Vendor.countDocuments(matchQuery);

    // Calculate total amount due to admin
    const totalDueResult = await Vendor.aggregate([
      { $match: { 'wallet.dues': { $gt: 0 }, isDeleted: { $ne: true }, ...adminFilter } },
      { $group: { _id: null, total: { $sum: '$wallet.dues' } } }
    ]);

    const totalDueToAdmin = Math.abs(totalDueResult[0]?.total || 0);

    // Format vendor data
    const vendorData = vendors.map(v => ({
      _id: v._id,
      name: v.name,
      businessName: v.businessName,
      phone: v.phone,
      email: v.email,
      profilePhoto: v.profilePhoto,
      dues: v.wallet?.dues || 0,
      earnings: v.wallet?.earnings || 0,
      amountDue: v.wallet?.dues || 0,
      balance: (v.wallet?.earnings || 0) - (v.wallet?.dues || 0), // Net for reference
      totalCashCollected: v.wallet?.totalCashCollected || 0,
      cashLimit: v.wallet?.cashLimit || 10000,
      isBlocked: v.wallet?.isBlocked || false
    }));

    res.status(200).json({
      success: true,
      data: vendorData,
      summary: {
        totalDueToAdmin,
        vendorsWithDue: await Vendor.countDocuments({ 'wallet.dues': { $gt: 0 }, isDeleted: { $ne: true }, ...adminFilter })
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor balances error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor balances'
    });
  }
};

/**
 * Get specific vendor's ledger/transactions
 */
const getVendorLedger = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { page = 1, limit = 50, type } = req.query;

    const vendor = await Vendor.findById(vendorId)
      .select('name businessName phone wallet');

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Security check
    const vendorFilter = await getVendorQueryFilter(req.user);
    if (vendorFilter._id && vendorFilter._id.$in) {
      if (!vendorFilter._id.$in.map(v => v.toString()).includes(vendorId)) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const query = { vendorId: new mongoose.Types.ObjectId(vendorId) };
    if (type) query.type = type;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const transactions = await Transaction.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('bookingId', 'bookingNumber serviceName');

    const total = await Transaction.countDocuments(query);

    res.status(200).json({
      success: true,
      vendor: {
        _id: vendor._id,
        name: vendor.name,
        businessName: vendor.businessName,
        phone: vendor.phone,
        phone: vendor.phone,
        dues: vendor.wallet?.dues || 0,
        earnings: vendor.wallet?.earnings || 0,
        amountDue: vendor.wallet?.dues || 0
      },
      data: transactions,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor ledger error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor ledger'
    });
  }
};

/**
 * Get all pending settlement requests
 */
const getPendingSettlements = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const matchQuery = { status: 'pending' };
    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(matchQuery, bookingFilter);

    const settlements = await Settlement.find(matchQuery)
      .populate('vendorId', 'name businessName phone profilePhoto wallet.balance')
      .sort({ createdAt: 1 }) // Oldest first
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Settlement.countDocuments(matchQuery);

    // Calculate total pending settlement amount
    const totalPending = await Settlement.aggregate([
      { $match: matchQuery },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    res.status(200).json({
      success: true,
      data: settlements,
      summary: {
        totalPendingAmount: totalPending[0]?.total || 0,
        pendingCount: total
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get pending settlements error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch pending settlements'
    });
  }
};

/**
 * Approve settlement request
 */
const approveSettlement = async (req, res) => {
  try {
    const { settlementId } = req.params;
    const { adminNotes } = req.body;
    const adminId = req.user.id;

    const settlement = await Settlement.findById(settlementId);
    if (!settlement) {
      return res.status(404).json({
        success: false,
        message: 'Settlement not found'
      });
    }

    if (settlement.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: 'Settlement is not in pending status'
      });
    }

    const vendor = await Vendor.findById(settlement.vendorId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const currentDues = vendor.wallet?.dues || 0;

    // Settlement reduces DUES and increases TOTAL SETTLED — applied as a single atomic $inc
    // rather than read-then-save, so this can never race a booking completing for the same
    // vendor at the same moment and silently lose one side of the two updates (see
    // applyVendorWalletSettlement in commissionService.js for the same class of fix).
    let updatedVendor = await Vendor.findByIdAndUpdate(
      vendor._id,
      { $inc: { 'wallet.dues': -settlement.amount, 'wallet.totalSettled': settlement.amount } },
      { new: true }
    );
    // A settlement should never leave dues negative — clamp defensively rather than let an
    // over-recorded settlement amount push the balance the wrong way.
    if (updatedVendor.wallet.dues < 0) {
      updatedVendor = await Vendor.findByIdAndUpdate(
        vendor._id,
        { $set: { 'wallet.dues': 0 } },
        { new: true }
      );
    }

    // Auto-unblock if dues drop below limit
    if (updatedVendor.wallet.isBlocked && updatedVendor.wallet.dues <= (updatedVendor.wallet.cashLimit || 10000)) {
      updatedVendor = await Vendor.findByIdAndUpdate(
        vendor._id,
        { $set: { 'wallet.isBlocked': false, 'wallet.blockedAt': null, 'wallet.blockReason': null } },
        { new: true }
      );
    }

    // Update settlement
    settlement.status = 'approved';
    settlement.processedBy = adminId;
    settlement.processedAt = new Date();
    settlement.adminNotes = adminNotes;
    settlement.balanceAfter = updatedVendor.wallet.dues;
    // Send Dues Payment (Settlement) Email
    const { sendDuesPaymentApprovedEmail } = require('../../services/emailService');
    sendDuesPaymentApprovedEmail(vendor, settlement.amount, updatedVendor.wallet.dues).catch(e => console.error(e));

    await settlement.save();

    // BUG-017 fix: approving a settlement used to only flip this same mutable Settlement
    // document's status field in place — there was no separate, append-only record of the event,
    // unlike every other money-moving action (withdrawals, cash collections) which already logs
    // a Transaction. Without this, the "History" tab has nothing immutable to show/audit against,
    // and the dashboard's weekly-collection card (which aggregates Transaction type:'settlement')
    // always read ₹0. Mirrors the exact pattern already used in approveWithdrawal below.
    // Settlement.paymentMethod ('upi'/'bank_transfer'/'cash'/'other') and Transaction.paymentMethod
    // are two independently-defined enums — 'upi' isn't a valid Transaction.paymentMethod value,
    // so it must be mapped rather than passed through directly or this create() would throw.
    const settlementToTransactionMethod = { upi: 'online', bank_transfer: 'bank_transfer', cash: 'cash', other: 'other' };
    await Transaction.create({
      vendorId: vendor._id,
      type: 'settlement',
      amount: settlement.amount,
      status: 'completed',
      paymentMethod: settlementToTransactionMethod[settlement.paymentMethod] || 'other',
      description: `Dues settlement approved for ${vendor.businessName || vendor.name}. Amount: ₹${settlement.amount}`,
      referenceId: settlement.paymentReference || null,
      balanceBefore: currentDues,
      balanceAfter: updatedVendor.wallet.dues,
      metadata: {
        settlementId: settlement._id,
        processedBy: adminId
      }
    });

    // Record this settlement in the earning tracker
    recordSettlement(new Date(), settlement.amount);

    res.status(200).json({
      success: true,
      message: 'Settlement approved successfully',
      data: {
        settlement,
        newDues: updatedVendor.wallet.dues
      }
    });
  } catch (error) {
    console.error('Approve settlement error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to approve settlement'
    });
  }
};

/**
 * Reject settlement request
 */
const rejectSettlement = async (req, res) => {
  try {
    const { settlementId } = req.params;
    const { rejectionReason } = req.body;
    const adminId = req.user.id;

    if (!rejectionReason) {
      return res.status(400).json({
        success: false,
        message: 'Rejection reason is required'
      });
    }

    const settlement = await Settlement.findById(settlementId);
    if (!settlement) {
      return res.status(404).json({
        success: false,
        message: 'Settlement not found'
      });
    }

    if (settlement.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: 'Settlement is not in pending status'
      });
    }

    settlement.status = 'rejected';
    settlement.processedBy = adminId;
    settlement.processedAt = new Date();
    settlement.rejectionReason = rejectionReason;
    await settlement.save();

    res.status(200).json({
      success: true,
      message: 'Settlement rejected',
      data: settlement
    });
  } catch (error) {
    console.error('Reject settlement error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reject settlement'
    });
  }
};

/**
 * Get settlement history (all statuses)
 */
const getSettlementHistory = async (req, res) => {
  try {
    const { page = 1, limit = 50, status, vendorId, search } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const query = {};
    if (status && status !== 'all') query.status = status;
    if (vendorId) query.vendorId = vendorId;

    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      const matchingVendors = await Vendor.find({
        $or: [
          { name: searchRegex },
          { businessName: searchRegex },
          { phone: searchRegex }
        ]
      }).select('_id');
      const vendorIds = matchingVendors.map(v => v._id);
      query.$or = [
        { vendorId: { $in: vendorIds } },
        { paymentReference: searchRegex },
        { adminNotes: searchRegex }
      ];
    }

    const settlements = await Settlement.find(query)
      .populate('vendorId', 'name businessName phone profilePhoto email')
      .populate('processedBy', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Settlement.countDocuments(query);

    res.status(200).json({
      success: true,
      data: settlements,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get settlement history error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch settlement history'
    });
  }
};

/**
 * Dashboard summary for admin
 */
const getSettlementDashboard = async (req, res) => {
  try {
    const adminFilter = await getVendorQueryFilter(req.user);
    const bookingFilter = await getBookingQueryFilter(req.user);

    // Total amount due to admin
    const totalDueResult = await Vendor.aggregate([
      { $match: { 'wallet.dues': { $gt: 0 }, ...adminFilter } },
      { $group: { _id: null, total: { $sum: '$wallet.dues' } } }
    ]);
    const totalDueToAdmin = totalDueResult[0]?.total || 0;

    // Pending settlements
    const pendingSettlements = await Settlement.aggregate([
      { $match: { status: 'pending', ...bookingFilter } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]);

    // Today's cash collections
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayCollections = await Transaction.aggregate([
      {
        $match: {
          ...bookingFilter,
          type: 'cash_collected',
          createdAt: { $gte: today }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      }
    ]);

    // This week settlements
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 7);
    const weekSettlements = await Transaction.aggregate([
      {
        $match: {
          ...bookingFilter,
          type: 'settlement',
          status: 'completed',
          createdAt: { $gte: weekStart }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalDueToAdmin,
        vendorsWithDue: await Vendor.countDocuments({ 'wallet.dues': { $gt: 0 }, ...adminFilter }),
        pendingSettlements: {
          amount: pendingSettlements[0]?.total || 0,
          count: pendingSettlements[0]?.count || 0
        },
        todayCashCollected: {
          amount: todayCollections[0]?.total || 0,
          count: todayCollections[0]?.count || 0
        },
        weeklySettlements: {
          amount: weekSettlements[0]?.total || 0,
          count: weekSettlements[0]?.count || 0
        }
      }
    });
  } catch (error) {
    console.error('Get settlement dashboard error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard data'
    });
  }
};

/**
 * Block Vendor (Manual or auto-triggered)
 */
const blockVendor = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { reason } = req.body;

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    vendor.wallet.isBlocked = true;
    vendor.wallet.blockedAt = new Date();
    vendor.wallet.blockReason = reason || 'Blocked by admin due to pending dues.';
    await vendor.save();

    res.status(200).json({ success: true, message: 'Vendor blocked successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Unblock Vendor
 */
const unblockVendor = async (req, res) => {
  try {
    const { vendorId } = req.params;

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    vendor.wallet.isBlocked = false;
    vendor.wallet.blockedAt = null;
    vendor.wallet.blockReason = null;
    await vendor.save();

    res.status(200).json({ success: true, message: 'Vendor unblocked successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update Vendor Cash Limit
 */
const updateCashLimit = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { limit } = req.body;

    if (!limit || limit < 0) {
      return res.status(400).json({ success: false, message: 'Invalid limit' });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    // cashLimit itself isn't a counter (nothing else concurrently increments it), so a plain
    // atomic $set is enough here — the dues/earnings increments this reads next are what actually
    // need to stay race-safe, and those are never touched by this endpoint.
    await Vendor.updateOne({ _id: vendor._id }, { $set: { 'wallet.cashLimit': limit } });

    // BUG-031 fix: this used to only ever auto-UNBLOCK (when the new limit covers dues) — there
    // was no symmetric check for the opposite case, so an admin lowering the limit below a
    // vendor's current exposure saved silently: no exceeded-state, no admin alert, and (since
    // wallet.isBlocked was never set) nothing to stop the vendor accepting further cash jobs.
    // enforceVendorCashLimit is the exact same auto-block+notify path every other dues-changing
    // action already goes through (booking completion, per-visit settlement) — reusing it here
    // keeps the exceeded-state and alerting consistent instead of a one-off duplicate check, and
    // its own netOwed (dues - earnings) measure replaces the old dues-only unblock comparison
    // below so entering/leaving the blocked state is judged by the same number both ways.
    const netOwed = vendor.wallet.dues || 0;
    let isBlocked = vendor.wallet.isBlocked;
    if (netOwed <= limit) {
      if (vendor.wallet.isBlocked) {
        await Vendor.updateOne(
          { _id: vendor._id },
          { $set: { 'wallet.isBlocked': false, 'wallet.blockedAt': null, 'wallet.blockReason': null } }
        );
        isBlocked = false;
      }
    } else {
      const { enforceVendorCashLimit } = require('../../services/commissionService');
      const updated = await enforceVendorCashLimit({
        _id: vendor._id,
        businessName: vendor.businessName,
        name: vendor.name,
        wallet: { dues: vendor.wallet.dues, earnings: vendor.wallet.earnings, cashLimit: limit }
      });
      isBlocked = updated?.wallet?.isBlocked ?? true;
    }

    res.status(200).json({
      success: true,
      message: isBlocked
        ? `Cash limit updated. Warning: vendor's current exposure (₹${netOwed.toFixed(2)}) exceeds this limit — vendor has been blocked from new cash-payment jobs until dues are settled.`
        : 'Cash limit updated successfully',
      limit,
      isOverLimit: !!isBlocked,
      netOwed
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Direct Due Clearance by Admin
 * Records settlement history, updates vendor wallet dues & cash limit status, logs transaction
 */
const clearVendorDue = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { amount, paymentMethod = 'cash', paymentReference, adminNotes } = req.body;
    const adminId = req.user.id || req.user._id;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'A valid clearance amount greater than 0 is required.'
      });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const currentDues = Number(vendor.wallet?.dues || 0);
    if (currentDues <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Vendor has no outstanding dues to clear.'
      });
    }

    if (parsedAmount > currentDues) {
      return res.status(400).json({
        success: false,
        message: `Clearance amount (₹${parsedAmount}) cannot exceed outstanding dues (₹${currentDues}).`
      });
    }

    const actualClearAmount = Math.min(parsedAmount, currentDues);

    // Atomically decrement dues and increment totalSettled
    let updatedVendor = await Vendor.findByIdAndUpdate(
      vendor._id,
      {
        $inc: {
          'wallet.dues': -actualClearAmount,
          'wallet.totalSettled': actualClearAmount
        }
      },
      { new: true }
    );

    // Defensive clamping
    if (updatedVendor.wallet.dues < 0) {
      updatedVendor = await Vendor.findByIdAndUpdate(
        vendor._id,
        { $set: { 'wallet.dues': 0 } },
        { new: true }
      );
    }

    // Auto-unblock if dues drop below cash limit
    if (updatedVendor.wallet.isBlocked && updatedVendor.wallet.dues <= (updatedVendor.wallet.cashLimit || 10000)) {
      updatedVendor = await Vendor.findByIdAndUpdate(
        vendor._id,
        { $set: { 'wallet.isBlocked': false, 'wallet.blockedAt': null, 'wallet.blockReason': null } },
        { new: true }
      );
    }

    const cleanRef = paymentReference && paymentReference.trim()
      ? paymentReference.trim()
      : `CLEAR-DUE-${Date.now()}`;

    const validMethod = ['upi', 'bank_transfer', 'cash', 'other'].includes(paymentMethod)
      ? paymentMethod
      : 'cash';

    // Create Settlement record
    const settlement = await Settlement.create({
      vendorId: vendor._id,
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
      amount: actualClearAmount,
      balanceBefore: currentDues,
      balanceAfter: updatedVendor.wallet.dues,
      status: 'approved',
      paymentMethod: validMethod,
      paymentReference: cleanRef,
      adminNotes: adminNotes ? adminNotes.trim() : 'Direct due clearance recorded by Admin',
      processedBy: adminId,
      processedAt: new Date()
    });

    // Create Transaction record
    const settlementToTransactionMethod = { upi: 'online', bank_transfer: 'bank_transfer', cash: 'cash', other: 'other' };
    await Transaction.create({
      vendorId: vendor._id,
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
      type: 'settlement',
      amount: actualClearAmount,
      status: 'completed',
      paymentMethod: settlementToTransactionMethod[validMethod] || 'cash',
      description: `Due clearance of ₹${actualClearAmount} for ${vendor.businessName || vendor.name}. Remaining dues: ₹${updatedVendor.wallet.dues}`,
      referenceId: cleanRef,
      balanceBefore: currentDues,
      balanceAfter: updatedVendor.wallet.dues,
      metadata: {
        settlementId: settlement._id,
        processedBy: adminId,
        directClearance: true
      }
    });

    // Record in earning tracker
    recordSettlement(new Date(), actualClearAmount);

    // Send email notification
    try {
      const { sendDuesPaymentApprovedEmail } = require('../../services/emailService');
      sendDuesPaymentApprovedEmail(vendor, actualClearAmount, updatedVendor.wallet.dues).catch(e => console.error(e));
    } catch (emailErr) {
      console.error('Email notification error:', emailErr.message);
    }

    res.status(200).json({
      success: true,
      message: `Successfully cleared ₹${actualClearAmount} dues for ${vendor.businessName || vendor.name}`,
      data: {
        settlement,
        newDues: updatedVendor.wallet.dues,
        isBlocked: updatedVendor.wallet.isBlocked
      }
    });
  } catch (error) {
    console.error('Clear vendor due error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to clear vendor dues'
    });
  }
};

module.exports = {
  getVendorBalances,
  getVendorLedger,
  getPendingSettlements,
  approveSettlement,
  rejectSettlement,
  getSettlementHistory,
  getSettlementDashboard,
  blockVendor,
  unblockVendor,
  updateCashLimit,
  clearVendorDue,

  // Withdrawal functions
  getWithdrawalRequests: async (req, res) => {
    try {
      const { page = 1, limit = 20, status } = req.query;
      const skip = (parseInt(page) - 1) * parseInt(limit);

      // status: 'pending' (default — unchanged for every existing caller), 'approved', 'rejected',
      // or 'all' to see every request regardless of status — lets the admin UI offer a status
      // filter instead of only ever seeing the pending queue.
      const matchQuery = {};
      if (!status || status === 'pending') matchQuery.status = 'pending';
      else if (['approved', 'rejected'].includes(status)) matchQuery.status = status;
      // status === 'all': no status filter at all.

      const bookingFilter = await getBookingQueryFilter(req.user);
      addScope(matchQuery, bookingFilter);

      // Populates the whole wallet object so the admin "Available Earnings" card
      // (Settlements/index.jsx) can read wallet.earnings — real job income only, kept
      // independent of wallet.credits (a separate spendable pool a vendor can also top up
      // directly by buying a lead-acceptance credit package) — see applyVendorWalletSettlement
      // in commissionService.js and approveWithdrawal below, which validates against this same
      // field.
      const withdrawals = await Withdrawal.find(matchQuery)
        .populate('vendorId', 'name businessName phone wallet')
        .populate('workerId', 'name phone wallet.balance')
        .populate('processedBy', 'name')
        .sort(matchQuery.status === 'pending' ? { createdAt: 1 } : { processedDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit));

      const total = await Withdrawal.countDocuments(matchQuery);

      res.status(200).json({
        success: true,
        data: withdrawals,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / parseInt(limit))
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  },

  approveWithdrawal: async (req, res) => {
    try {
      const { withdrawalId } = req.params;
      const { transactionReference, notes } = req.body;
      const adminId = req.user.id;

      // Fetch global settings for rates
      const Settings = require('../../models/Settings');
      const settings = await Settings.findOne({ type: 'global' });
      const tdsRate = Math.max(0, Number(settings?.tdsWithdrawalPercentage) || 0); // the withdrawal's own TDS rate (0 = off)

      const withdrawal = await Withdrawal.findById(withdrawalId);
      if (!withdrawal) return res.status(404).json({ success: false, message: 'Withdrawal not found' });
      if (withdrawal.status !== 'pending') return res.status(400).json({ success: false, message: 'Not pending' });

      if (withdrawal.userType === 'worker') {
        const Worker = require('../../models/Worker');
        const worker = await Worker.findById(withdrawal.workerId);
        if (!worker) return res.status(404).json({ success: false, message: 'Worker not found' });

        if ((worker.wallet?.balance || 0) < withdrawal.amount) {
          return res.status(400).json({
            success: false,
            message: `Insufficient worker balance. Available: ₹${worker.wallet?.balance || 0}`
          });
        }

        // Deduct from worker balance
        worker.wallet.balance -= withdrawal.amount;
        worker.wallet.totalWithdrawn = (worker.wallet.totalWithdrawn || 0) + withdrawal.amount;
        await worker.save();

        withdrawal.status = 'approved';
        withdrawal.processedBy = adminId;
        withdrawal.processedDate = new Date();
        withdrawal.transactionReference = transactionReference;
        withdrawal.adminNotes = notes;
        withdrawal.netAmount = withdrawal.amount;
        await withdrawal.save();

        recordWithdrawal(new Date(), withdrawal.amount);

        // Transaction log for Worker
        await Transaction.create({
          workerId: worker._id,
          type: 'withdrawal',
          amount: withdrawal.amount,
          status: 'completed',
          paymentMethod: 'bank_transfer',
          description: `Withdrawal payout processed. Amount: ₹${withdrawal.amount}`,
          referenceId: transactionReference,
          metadata: {
            withdrawalId: withdrawal._id
          }
        });

        return res.status(200).json({
          success: true,
          message: 'Worker withdrawal approved successfully',
          data: {
            grossAmount: withdrawal.amount,
            netAmount: withdrawal.amount,
            transactionReference
          }
        });
      }

      const vendor = await Vendor.findById(withdrawal.vendorId);
      if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

      // BUG-028 fix: vendor.wallet.credits was used directly here — on a document where that
      // field is missing/undefined (e.g. an older vendor record predating this wallet field),
      // `undefined * 10` is NaN, and `NaN < withdrawal.amount` evaluates to `false` in JS, so the
      // check silently passed and let a genuinely ₹0-balance vendor's withdrawal get approved.
      // Coercing through Number(...) || 0 guarantees a real number here no matter what's stored.
      //
      // Reads wallet.earnings (real job income only — see applyVendorWalletSettlement in
      // commissionService.js), not wallet.credits*10. credits is a shared, spendable pool that
      // also includes anything the vendor topped up directly by buying a lead-acceptance credit
      // package (verifyCreditsPurchase) — approving a withdrawal against that combined balance
      // let a vendor buy ₹1000 of lead credits and immediately withdraw the same ₹1000 back out
      // as cash, for money that was never actually earned from a job.
      const availableBalance = (Number(vendor.wallet?.earnings) || 0) + (Number(vendor.wallet?.incentives) || 0);
      if (availableBalance < withdrawal.amount) {
        return res.status(400).json({
          success: false,
          message: `Insufficient earnings. Available: ₹${availableBalance}`
        });
      }

      // Platform Commission (Admin → Commission, settings.commissionRates by vendor level) is
      // NOT deducted again here — vendor.wallet.earnings only ever gets credited the vendor's
      // OWN share to begin with (applyVendorWalletSettlement in commissionService.js splits off
      // admin's commission at booking-settlement time, before anything reaches wallet.earnings).
      // Re-applying commissionRate at withdrawal time double-charged the vendor a second
      // commission on money that was already net of it. A withdrawal now deducts only TDS —
      // the one thing genuinely still owed on money as it leaves the platform.
      const grossAmount = withdrawal.amount;
      // TDS on the vendor's earning is taken by commissionService. The withdrawal takes its own TDS at tdsWithdrawalPercentage.
      const tdsAmount = Math.round((grossAmount * tdsRate) / 100);
      const netAmount = grossAmount - tdsAmount;

      // Deduct from vendor incentives and earnings proportionately
      const currentIncentives = Number(vendor.wallet?.incentives) || 0;
      let decIncentives = 0;
      let decEarnings = 0;
      if (currentIncentives >= grossAmount) {
        decIncentives = grossAmount;
      } else if (currentIncentives > 0) {
        decIncentives = currentIncentives;
        decEarnings = grossAmount - currentIncentives;
      } else {
        decEarnings = grossAmount;
      }

      vendor.wallet.earnings = (Number(vendor.wallet?.earnings) || 0) - decEarnings;
      vendor.wallet.incentives = (Number(vendor.wallet?.incentives) || 0) - decIncentives;
      // wallet.credits is the vendor-facing "Available Balance" (Wallet page) — it was credited
      // this exact ₹ amount, converted to Credits, the moment it landed in earnings/incentives
      // (applyVendorWalletSettlement / admin's manual incentive credit both mirror into credits
      // via rupeesToCredits). Approving a withdrawal took the money back out of earnings/
      // incentives above but never out of credits, so "Available Balance" stayed exactly where
      // it was before the withdrawal — as if nothing had been paid out at all.
      const { rupeesToCredits } = require('../../utils/walletCreditHelper');
      const creditsToDeduct = await rupeesToCredits(grossAmount);
      vendor.wallet.credits = Math.max(0, (Number(vendor.wallet?.credits) || 0) - creditsToDeduct);
      vendor.wallet.totalWithdrawn = (vendor.wallet.totalWithdrawn || 0) + grossAmount;
      await vendor.save();

      // Update withdrawal with details
      withdrawal.status = 'approved';
      withdrawal.processedBy = adminId;
      withdrawal.processedDate = new Date();
      withdrawal.transactionReference = transactionReference;
      withdrawal.adminNotes = notes;
      withdrawal.tdsRate = tdsRate;
      withdrawal.tdsAmount = tdsAmount;
      withdrawal.netAmount = netAmount;
      await withdrawal.save();

      // Record withdrawal payout in earning tracker
      // We pass the amount that legitimately left platform bounds to Vendor (including TDS tracking separately later if needed)
      recordWithdrawal(new Date(), grossAmount);

      // Send Withdrawal Approved Email
      const { sendWithdrawalApprovedEmail } = require('../../services/emailService');
      sendWithdrawalApprovedEmail(vendor, grossAmount, transactionReference).catch(e => console.error(e));

      // Transaction 1: Withdrawal Payout (Gross Amount Debited from Wallet)
      await Transaction.create({
        vendorId: vendor._id,
        type: 'withdrawal',
        amount: grossAmount,
        status: 'completed',
        paymentMethod: 'bank_transfer',
        description: `Withdrawal payout processed. Gross: ₹${grossAmount}`,
        referenceId: transactionReference,
        metadata: {
          withdrawalId: withdrawal._id,
          tdsRate,
          tdsAmount,
          netAmount
        }
      });

      // Transaction 2: TDS Deduction (only if any was taken)
      if (tdsAmount > 0) await Transaction.create({
        vendorId: vendor._id,
        type: 'tds_deduction',
        amount: tdsAmount,
        status: 'completed',
        paymentMethod: 'system',
        description: `TDS Deduction (${tdsRate}%) on withdrawal of ₹${grossAmount}`,
        referenceId: transactionReference,
        metadata: {
          withdrawalId: withdrawal._id,
          grossAmount,
          tdsRate,
          netAmountTransferred: netAmount
        }
      });

      res.status(200).json({
        success: true,
        message: 'Withdrawal approved with deductions',
        data: {
          grossAmount,
          tdsRate,
          tdsAmount,
          netAmount,
          transactionReference
        }
      });
    } catch (error) {
      console.error('Approve withdrawal error:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  },


  rejectWithdrawal: async (req, res) => {
    try {
      const { withdrawalId } = req.params;
      const { reason } = req.body;
      const adminId = req.user.id;

      const withdrawal = await Withdrawal.findById(withdrawalId);
      if (!withdrawal) return res.status(404).json({ success: false, message: 'Withdrawal not found' });

      withdrawal.status = 'rejected';
      withdrawal.processedBy = adminId;
      // Was `processedAt`, a field the Withdrawal schema never declared (only `processedDate`
      // exists) — mongoose's strict mode silently dropped it on save, so a rejected withdrawal
      // never actually recorded when it was rejected.
      withdrawal.processedDate = new Date();
      withdrawal.rejectionReason = reason;
      await withdrawal.save();



      res.status(200).json({ success: true, message: 'Withdrawal rejected' });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
};
