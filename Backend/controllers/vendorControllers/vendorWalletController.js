const { validationResult } = require('express-validator');
const Vendor = require('../../models/Vendor');
const Transaction = require('../../models/Transaction');
const Settlement = require('../../models/Settlement');
const Withdrawal = require('../../models/Withdrawal');
const Booking = require('../../models/Booking');
const Worker = require('../../models/Worker');
const { uploadPaymentScreenshot } = require('../../utils/cloudinaryUpload');

// Whose wallet a read handler serves: the logged-in vendor, or — for the admin's read-only view of
// a vendor's wallet (routes/admin-routes/vendorManagement.routes.js) — the vendor the admin opened,
// set by that route after its zone-scope check. Lets the admin see exactly what the vendor sees.
const walletVendorId = (req) => req.walletVendorId || req.user.id;

/**
 * Get vendor wallet with ledger balance
 * Get vendor wallet with ledger details
 * dues = Amount owed to admin
 * earnings = Amount admin owes vendor
 */
const getWallet = async (req, res) => {
  try {
    const vendorId = walletVendorId(req);
    const { getWalletCreditValue } = require('../../utils/walletCreditHelper');
    // Run Vendor lookup, Settlement count query and the admin-configurable Credit rate in parallel
    const [vendor, pendingSettlements, creditRate] = await Promise.all([
      Vendor.findById(vendorId).select('wallet name businessName'),
      Settlement.countDocuments({ vendorId, status: 'pending' }),
      getWalletCreditValue()
    ]);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const dues = vendor.wallet?.dues || 0;
    // wallet.credits is the vendor's single unified, spendable "Available Balance" — every
    // completed job's commission and every admin incentive credits it (alongside wallet.earnings,
    // see applyVendorWalletSettlement/giveVendorIncentive), and a vendor can also top it up
    // directly by buying a lead-acceptance credit package (verifyCreditsPurchase below). This is
    // what the wallet page shows (in Credits, with the ₹ equivalent) and what booking-accept fees
    // deduct from. The ₹-per-Credit rate is admin-configurable (Settings.walletCreditValue).
    // wallet.earnings is kept as a SEPARATE, real-job-income-only figure purely to cap
    // requestWithdrawal — a credit-package purchase must never become real cash a vendor can pull
    // to their bank account, so bank withdrawals stay limited to what was actually earned
    // (+ incentives), even though day-to-day spending draws from the combined `credits` balance.
    const earnings = vendor.wallet?.earnings || 0;
    const incentives = vendor.wallet?.incentives || 0;
    const credits = vendor.wallet?.credits || 0;
    const availableBalance = credits * creditRate;
    const frozenCredits = Math.max(0, vendor.wallet?.frozenCredits || 0);
    const totalWithdrawn = vendor.wallet?.totalWithdrawn || 0;
    const totalCashCollected = vendor.wallet?.totalCashCollected || 0;
    const totalSettled = vendor.wallet?.totalSettled || 0;

    res.status(200).json({
      success: true,
      data: {
        dues,
        earnings,
        incentives,
        totalEarnings: earnings + incentives,
        credits,
        availableBalance,
        // Lead-acceptance fees held against accepted bookings (already out of `credits`; returned
        // when the work is done) — see services/leadFeeHoldService.js.
        frozenCredits,
        frozenAmount: frozenCredits * creditRate,
        creditRate,
        amountDue: dues, // Clarification for frontend but 'dues' is self-explanatory
        balance: availableBalance - dues, // Net position for reference (optional)
        totalWithdrawn,
        totalCashCollected,
        totalSettled,
        pendingSettlements,
        cashLimit: vendor.wallet?.cashLimit || 10000,
        vendor: {
          name: vendor.name,
          businessName: vendor.businessName,
          wallet: vendor.wallet
        }
      }
    });
  } catch (error) {
    console.error('Get vendor wallet error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet'
    });
  }
};

/**
 * Get vendor transactions/ledger
 */
const getTransactions = async (req, res) => {
  try {
    const vendorId = walletVendorId(req);
    const { page = 1, limit = 20, type, status } = req.query;

    // booking_acceptance and refund are admin's own revenue ledger entries for the lead-acceptance fee
    // and its reversal — the vendor's side of those same events are already the CreditTransaction
    // ('lead_deduct' and 'refund') shown via the credits history merge on the frontend (Wallet/index.jsx).
    // Showing these Transaction rows too duplicated the exact same event a second time.
    const query = { vendorId, type: { $nin: ['online_collection', 'booking_acceptance', 'refund', 'lead_freeze', 'lead_unfreeze'] } };
    if (type) {
      if (type === 'cash_collected' || type === 'cash_collection') {
        query.type = { $in: ['cash_collected', 'cash_collection'] };
      } else {
        query.type = type;
      }
    }
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const transactions = await Transaction.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('bookingId', 'bookingNumber serviceName scheduledDate')
      // Lets the vendor see WHICH of their workers a credit is attributed to — earnings_credit
      // rows now carry workerId whenever a worker (not the vendor) performed the booking.
      .populate('workerId', 'name profilePhoto');

    const total = await Transaction.countDocuments(query);

    res.status(200).json({
      success: true,
      data: transactions,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor transactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transactions'
    });
  }
};

/**
 * Record cash collection from customer
 * Uses VendorBill as the single source of truth for earnings.
 */
const recordCashCollection = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const bookingId = req.body.bookingId;
    const amount = Number(req.body.amount);
    const notes = req.body.notes;

    if (!bookingId || !amount || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Booking ID and valid amount are required'
      });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Verify booking belongs to this vendor
    const booking = await Booking.findOne({
      _id: bookingId,
      vendorId
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or does not belong to this vendor'
      });
    }

    // Fetch VendorBill (single source of truth for earnings)
    const VendorBill = require('../../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    let vendorEarning = 0;
    const grandTotal = amount;

    if (bill) {
      vendorEarning = bill.vendorTotalEarning;
      bill.status = 'paid';
      bill.paidAt = new Date();
      await bill.save();
    }

    // Atomic wallet update
    const currentDues = (vendor.wallet.dues || 0) + grandTotal;
    // wallet.earnings tracks real job income only (see applyVendorWalletSettlement in
    // commissionService.js) — reading it directly here, not credits*10, since credits also
    // includes anything the vendor separately bought via a credit package and would otherwise
    // let a purchase make this cash-limit check look safer than it really is.
    const currentEarnings = (vendor.wallet.earnings || 0) + vendorEarning;
    const cashLimit = vendor.wallet.cashLimit || 10000;
    const netOwed = currentDues - currentEarnings;

    const { rupeesToCredits } = require('../../utils/walletCreditHelper');
    const updateQuery = {
      $inc: {
        'wallet.dues': grandTotal,
        'wallet.credits': await rupeesToCredits(vendorEarning),
        'wallet.earnings': vendorEarning,
        'wallet.totalCashCollected': grandTotal
      }
    };

    if (netOwed > cashLimit) {
      updateQuery.$set = {
        'wallet.isBlocked': true,
        'wallet.blockedAt': new Date(),
        'wallet.blockReason': `Cash limit exceeded. Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`
      };

      // Notify admins
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        const Admin = require('../../models/Admin');

        const admins = await Admin.find({ isActive: true }).select('_id');

        for (const admin of admins) {
          await createNotification({
            adminId: admin._id,
            type: 'vendor_cash_limit_exceeded',
            title: '⚠️ Cash Limit Exceeded',
            message: `${vendor.businessName || vendor.name} exceeded cash limit! Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`,
            relatedId: vendor._id,
            relatedType: 'vendor',
            data: {
              vendorId: vendor._id,
              vendorName: vendor.businessName || vendor.name,
              netOwed,
              cashLimit
            },
            pushData: {
              type: 'admin_alert',
              link: '/admin/settlements'
            }
          });
        }
        console.log(`[CashLimit] Notified ${admins.length} admins: ${vendor.name} exceeded limit`);
      } catch (notifyErr) {
        console.error('[CashLimit] Failed to notify admins:', notifyErr);
      }
    }

    await Vendor.findByIdAndUpdate(vendorId, updateQuery);

    // Update booking status
    booking.status = 'completed';
    booking.paymentStatus = 'collected by vendor';
    booking.paymentMethod = 'cash collected';
    booking.completedAt = new Date();
    await booking.save();

    // Create transaction record for Cash Collection
    const transaction = await Transaction.create({
      vendorId,
      bookingId,
      type: 'cash_collected',
      amount: grandTotal,
      status: 'completed',
      paymentMethod: 'cash collected',
      description: `Cash ₹${grandTotal} collected. Dues increased.`,
      metadata: {
        notes,
        type: 'dues_increase',
        billId: bill?._id?.toString(),
        vendorEarning,
        companyRevenue: bill?.companyRevenue
      }
    });

    // Create earnings credit transaction
    if (vendorEarning > 0) {
      await Transaction.create({
        vendorId,
        bookingId,
        type: 'earnings_credit',
        amount: vendorEarning,
        status: 'completed',
        paymentMethod: 'system',
        description: `Earnings ₹${vendorEarning} credited for booking #${booking.bookingNumber}`,
        metadata: {
          type: 'earnings_increase',
          billId: bill?._id?.toString(),
          serviceEarning: bill?.vendorServiceEarning,
          partsEarning: bill?.vendorPartsEarning
        }
      });
    }

    // Update booking payment status
    booking.paymentStatus = 'paid';
    booking.paymentMethod = 'cash';
    await booking.save();

    const newDues = currentDues;
    const newEarnings = currentEarnings;
    const newBalance = newEarnings - newDues;

    res.status(200).json({
      success: true,
      message: 'Cash collection recorded successfully',
      data: {
        transaction,
        newBalance,
        amountDue: newDues
      }
    });
  } catch (error) {
    console.error('Record cash collection error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to record cash collection'
    });
  }
};

/**
 * Request settlement (vendor pays admin to clear negative balance)
 */
const requestSettlement = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0].msg,
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { amount, paymentMethod, paymentReference, paymentProof, notes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Valid amount is required'
      });
    }

    if (!paymentReference || !paymentReference.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Payment reference is required'
      });
    }

    const cleanRef = paymentReference.trim();
    if (cleanRef.length < 8 || cleanRef.length > 30) {
      return res.status(400).json({
        success: false,
        message: 'Payment reference must be between 8 and 30 characters'
      });
    }

    if (/^(.)\1+$/.test(cleanRef)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid, non-repeating reference number'
      });
    }

    if (!paymentProof) {
      return res.status(400).json({
        success: false,
        message: 'Payment screenshot is required'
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

    // Allow a small tolerance (₹1) for fractional credit rounding from UI (e.g. ₹551.68 vs ₹551.70)
    if (amount > currentDues + 1) {
      return res.status(400).json({
        success: false,
        message: `Settlement amount (₹${amount}) cannot exceed current dues (₹${currentDues})`
      });
    }

    // Cap the actual settlement amount to current dues so dues never become negative
    const settlementAmount = Math.min(Number(amount), currentDues);

    // Check for existing pending settlement
    const existingPending = await Settlement.findOne({
      vendorId,
      status: 'pending'
    });

    if (existingPending) {
      return res.status(400).json({
        success: false,
        message: 'You already have a pending settlement request. Please wait for it to be processed.'
      });
    }

    const creditRate = vendor.wallet?.creditRate || 10;
    const credits = req.body.credits !== undefined ? Number(req.body.credits) : (settlementAmount / creditRate);

    // Create settlement request
    const settlement = await Settlement.create({
      vendorId,
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
      amount: settlementAmount,
      credits,
      balanceBefore: currentDues,
      balanceAfter: Math.max(0, currentDues - settlementAmount), // Dues will decrease
      paymentMethod: paymentMethod || 'upi',
      paymentReference: cleanRef,
      paymentProof,
      vendorNotes: notes,
      status: 'pending'
    });

    // 🔔 NOTIFY ALL ADMINS about settlement request
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      const Admin = require('../../models/Admin');

      const admins = await Admin.find({ isActive: true }).select('_id');

      for (const admin of admins) {
        await createNotification({
          adminId: admin._id,
          type: 'vendor_settlement_request',
          title: '💰 Settlement Request',
          message: `${vendor.businessName || vendor.name} submitted settlement of ₹${amount}`,
          relatedId: settlement._id,
          relatedType: 'settlement',
          data: {
            vendorId: vendor._id,
            vendorName: vendor.businessName || vendor.name,
            amount,
            settlementId: settlement._id
          },
          pushData: {
            type: 'admin_alert',
            link: '/admin/settlements'
          }
        });
      }
      console.log(`[Settlement] Notified ${admins.length} admins about settlement request from ${vendor.name}`);
    } catch (notifyErr) {
      console.error('[Settlement] Failed to notify admins:', notifyErr);
    }

    res.status(200).json({
      success: true,
      message: 'Settlement request submitted successfully. Pending admin approval.',
      data: settlement
    });
  } catch (error) {
    console.error('Request settlement error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to submit settlement request'
    });
  }
};

/**
 * Request Withdrawal (Vendor requests payout of earnings)
 */
const requestWithdrawal = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { amount, bankDetails, notes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid amount is required' });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    // A frozen wallet's whole point is to stop money moving until dues are settled — the freeze
    // notification already tells the vendor "you can withdraw again once unfrozen", but nothing
    // here actually enforced that; a frozen vendor could still request a real payout.
    if (vendor.wallet?.isBlocked) {
      return res.status(403).json({
        success: false,
        message: `Your wallet is frozen${vendor.wallet.blockReason ? `: ${vendor.wallet.blockReason}` : ''}. Withdrawals are disabled until an admin unfreezes it.`
      });
    }

    // wallet.earnings, not credits*10 — see getWallet above. This is the exact check that used
    // to let a vendor withdraw real cash for a lead-acceptance credit package they'd just
    // bought: credits (and therefore the old credits*10 "earnings") rose the moment the purchase
    // was verified, with nothing distinguishing purchased credits from ones actually earned.
    const currentEarnings = (Number(vendor.wallet?.earnings) || 0) + (Number(vendor.wallet?.incentives) || 0);

    // Check pending withdrawals?
    const pendingWithdrawals = await Withdrawal.aggregate([
      { $match: { vendorId: vendor._id, status: 'pending' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const pendingAmount = pendingWithdrawals[0]?.total || 0;
    const availableEarnings = currentEarnings - pendingAmount;

    if (amount > availableEarnings) {
      return res.status(400).json({
        success: false,
        message: `Insufficient earnings. Available: ₹${availableEarnings} (Pending: ₹${pendingAmount})`
      });
    }

    const withdrawal = await Withdrawal.create({
      vendorId,
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
      amount,
      bankDetails,
      adminNotes: notes,
      status: 'pending'
    });

    // 🔔 NOTIFY ALL ADMINS about withdrawal request
    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      const Admin = require('../../models/Admin');

      const admins = await Admin.find({ isActive: true }).select('_id');

      for (const admin of admins) {
        await createNotification({
          adminId: admin._id,
          type: 'vendor_withdrawal_request',
          title: '💸 Withdrawal Request',
          message: `${vendor.businessName || vendor.name} requested withdrawal of ₹${amount}`,
          relatedId: withdrawal._id,
          relatedType: 'withdrawal',
          data: {
            vendorId: vendor._id,
            vendorName: vendor.businessName || vendor.name,
            amount,
            withdrawalId: withdrawal._id
          },
          pushData: {
            type: 'admin_alert',
            link: '/admin/settlements'
          }
        });
      }
      console.log(`[Withdrawal] Notified ${admins.length} admins about withdrawal request from ${vendor.name}`);
    } catch (notifyErr) {
      console.error('[Withdrawal] Failed to notify admins:', notifyErr);
    }

    res.status(200).json({
      success: true,
      message: 'Withdrawal request submitted successfully',
      data: withdrawal
    });

  } catch (error) {
    console.error('Request withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Failed to request withdrawal' });
  }
};

/**
 * Get vendor's settlement history
 */
const getSettlements = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { page = 1, limit = 20, status } = req.query;

    const query = { vendorId };
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const settlements = await Settlement.find(query)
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
    console.error('Get settlements error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch settlements'
    });
  }
};

/**
 * Get wallet summary for dashboard
 */
const getWalletSummary = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { getWalletCreditValue } = require('../../utils/walletCreditHelper');
    const [vendor, creditRate] = await Promise.all([
      Vendor.findById(vendorId).select('wallet'),
      getWalletCreditValue()
    ]);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const balance = vendor.wallet?.balance || 0;

    // Get today's cash collections
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayCollections = await Transaction.aggregate([
      {
        $match: {
          vendorId: vendor._id,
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

    // Get this week's collections
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 7);

    const weekCollections = await Transaction.aggregate([
      {
        $match: {
          vendorId: vendor._id,
          type: 'cash_collected',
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
        dues: vendor.wallet?.dues || 0,
        earnings: vendor.wallet?.earnings || 0, // real job income only — see getWallet above
        credits: vendor.wallet?.credits || 0,
        availableBalance: (vendor.wallet?.credits || 0) * creditRate, // unified spendable balance — see getWallet above
        creditRate,
        amountDue: vendor.wallet?.dues || 0,
        today: {
          amount: todayCollections[0]?.total || 0,
          count: todayCollections[0]?.count || 0
        },
        thisWeek: {
          amount: weekCollections[0]?.total || 0,
          count: weekCollections[0]?.count || 0
        }
      }
    });
  } catch (error) {
    console.error('Get wallet summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet summary'
    });
  }
};

/**
 * Pay worker for a booking
 */
const payWorker = async (req, res) => {
  // Worker payout is retired: the job's money settles to the vendor automatically, workers have no wallet.
  return res.status(410).json({ success: false, message: 'Worker payout is automatic now. Nothing to pay.' });
  try {
    const vendorId = req.user.id;
    const { bookingId, amount, notes, transactionId, screenshot, paymentMethod = 'cash' } = req.body;

    if (!bookingId || !amount || isNaN(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Valid booking ID and amount are required'
      });
    }

    const booking = await Booking.findOne({ _id: bookingId, vendorId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found or not authorized'
      });
    }

    if (!booking.workerId) {
      return res.status(400).json({
        success: false,
        message: 'No worker assigned to this booking'
      });
    }

    if (booking.workerPaymentStatus === 'PAID') {
      return res.status(400).json({
        success: false,
        message: 'Worker already paid for this booking'
      });
    }

    const worker = await require('../../models/Worker').findById(booking.workerId);
    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    // Upload screenshot to Cloudinary if provided
    let screenshotUrl = null;
    if (screenshot) {
      try {
        // Check if screenshot is base64
        if (screenshot.startsWith('data:image')) {
          screenshotUrl = await uploadPaymentScreenshot(screenshot, bookingId);
          console.log('Payment screenshot uploaded to Cloudinary:', screenshotUrl);
        } else {
          // If already a URL, use it as is
          screenshotUrl = screenshot;
        }
      } catch (uploadError) {
        console.error('Failed to upload payment screenshot:', uploadError);
        // Continue without screenshot rather than failing the entire payment
        screenshotUrl = null;
      }
    }

    // Record Transaction
    const transaction = new Transaction({
      vendorId,
      workerId: worker._id,
      bookingId: booking._id,
      type: 'worker_payment',
      amount: parseFloat(amount),
      status: 'completed',
      paymentMethod: paymentMethod || 'cash',
      description: `Payment for booking #${booking.bookingNumber}. ${notes || ''}`,
      referenceId: transactionId || null,
      metadata: {
        notes,
        transactionId,
        screenshot: screenshotUrl, // Store Cloudinary URL instead of base64
        paymentMethod
      }
    });

    // Update Worker balance (optional - depends on if we track worker earnings in wallet)
    if (!worker.wallet) worker.wallet = { balance: 0 };
    worker.wallet.balance += parseFloat(amount);

    // Update Booking
    booking.workerPaymentStatus = 'PAID';
    booking.isWorkerPaid = true;
    booking.workerPaidAt = new Date();
    booking.status = 'completed'; // Job is fully done and paid
    booking.completedAt = booking.completedAt || new Date();

    await Promise.all([
      transaction.save(),
      worker.save(),
      booking.save()
    ]);

    // Notify worker about payment
    const { createNotification } = require('../notificationControllers/notificationController');
    await createNotification({
      workerId: worker._id,
      type: 'payment_received',
      title: '💰 Payment Received',
      message: `You received ₹${amount.toLocaleString()} from ${booking.vendorId?.businessName || 'vendor'} for booking #${booking.bookingNumber}`,
      relatedId: booking._id,
      relatedType: 'booking',
      priority: 'high',
      pushData: {
        type: 'payment_received',
        bookingId: booking._id.toString(),
        amount: parseFloat(amount),
        link: `/worker/wallet`
      }
    });

    res.status(200).json({
      success: true,
      message: `Payment of ₹${amount} recorded for ${worker.name}`,
      data: {
        bookingId: booking._id,
        workerName: worker.name,
        amount: parseFloat(amount),
        screenshotUploaded: !!screenshotUrl
      }
    });
  } catch (error) {
    console.error('Pay worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to record payment'
    });
  }
};

/**
 * Get vendor's withdrawal history
 */
const getWithdrawals = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { page = 1, limit = 20, status } = req.query;

    const query = { vendorId };
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const withdrawals = await Withdrawal.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Withdrawal.countDocuments(query);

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
    console.error('Get withdrawals error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawals'
    });
  }
};

/**
 * Get comprehensive earnings analytics (Charts & Breakdowns)
 */
const getEarningsAnalytics = async (req, res) => {
  try {
    const mongoose = require('mongoose');
    const vendorId = new mongoose.Types.ObjectId(req.user.id);
    const { period = 'monthly', filter = 'all' } = req.query; // period for chart grouping

    // Time ranges
    const now = new Date();
    const todayStart = new Date(now.setHours(0, 0, 0, 0));

    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - 7);
    weekStart.setHours(0, 0, 0, 0);

    const monthStart = new Date(now);
    monthStart.setMonth(now.getMonth() - 1);
    monthStart.setHours(0, 0, 0, 0);

    // Earning Types
    const earningTypes = ['credit', 'commission', 'earnings_credit'];
    // Money that leaves the vendor: the lead-acceptance fee taken when they accept a booking
    // ('booking_acceptance') and the platform's share they owe after collecting cash
    // ('cash_collection'). Both were missing here, so they showed as GREEN "+" earnings in the
    // vendor's Recent Activity and the Deductions total stayed ₹0.
    const deductionTypes = ['debit', 'penalty', 'tds_deduction', 'platform_fee', 'convenience_fee', 'booking_acceptance', 'cash_collection'];
    const bonusTypes = ['bonus']; // If you introduce a 'bonus' type later

    // 1. Get Totals (Today, Week, Month, All-Time)
    // We will aggregate all 'earning' transactions
    const totalsAggregation = await Transaction.aggregate([
      {
        $match: {
          vendorId: vendorId,
          type: { $in: earningTypes },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          today: {
            $sum: { $cond: [{ $gte: ['$createdAt', todayStart] }, '$amount', 0] }
          },
          week: {
            $sum: { $cond: [{ $gte: ['$createdAt', weekStart] }, '$amount', 0] }
          },
          month: {
            $sum: { $cond: [{ $gte: ['$createdAt', monthStart] }, '$amount', 0] }
          }
        }
      }
    ]);

    const totals = totalsAggregation[0] || { total: 0, today: 0, week: 0, month: 0 };

    // 2. Get Breakdowns (Bonuses, Deductions, Commissions)
    let dateFilter = {};
    if (filter === 'today') dateFilter = { $gte: todayStart };
    else if (filter === 'week') dateFilter = { $gte: weekStart };
    else if (filter === 'month') dateFilter = { $gte: monthStart };

    const breakdownMatch = {
      vendorId: vendorId,
      status: 'completed'
    };
    if (filter !== 'all') {
      breakdownMatch.createdAt = dateFilter;
    }

    const breakdownsAggregation = await Transaction.aggregate([
      { $match: breakdownMatch },
      {
        $group: {
          _id: null,
          totalEarnings: {
            $sum: { $cond: [{ $in: ['$type', earningTypes] }, '$amount', 0] }
          },
          totalDeductions: {
            // A refund to the vendor (e.g. the lead fee handed back when a booking is cancelled)
            // undoes an earlier deduction, so it comes off the total instead of being ignored.
            $sum: {
              $cond: [
                { $in: ['$type', deductionTypes] },
                '$amount',
                { $cond: [{ $eq: ['$type', 'refund'] }, { $multiply: ['$amount', -1] }, 0] }
              ]
            }
          },
          totalBonuses: {
            // For now, assume any 'credit' with 'bonus' in description is a bonus
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$type', 'credit'] },
                    { $regexMatch: { input: { $toLower: '$description' }, regex: 'bonus' } }
                  ]
                },
                '$amount',
                0
              ]
            }
          }
        }
      }
    ]);

    const breakdown = breakdownsAggregation[0] || { totalEarnings: 0, totalDeductions: 0, totalBonuses: 0 };

    // 3. Get Chart Data
    let groupFormat = '%Y-%m-%d'; // default daily
    if (period === 'weekly') groupFormat = '%Y-%W';
    else if (period === 'monthly') groupFormat = '%Y-%m';

    const chartMatch = {
      vendorId: vendorId,
      type: { $in: earningTypes },
      status: 'completed'
    };
    if (filter !== 'all') {
      chartMatch.createdAt = dateFilter;
    }

    const chartData = await Transaction.aggregate([
      {
        $match: chartMatch
      },
      {
        $group: {
          _id: {
            $dateToString: { format: groupFormat, date: '$createdAt', timezone: '+05:30' }
          },
          amount: { $sum: '$amount' }
        }
      },
      { $sort: { _id: 1 } },
      { $limit: 30 } // Limit to last 30 points
    ]);

    // 4. Recent History (Combined Earnings & Deductions)
    // 'online_collection' is the platform's own record of what the customer paid online — it is
    // neither money the vendor earned nor money taken from them, so it doesn't belong in a
    // vendor's earnings activity (it was showing as a green "+₹189").
    const history = await Transaction.find({ ...breakdownMatch, type: { $ne: 'online_collection' } })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('type amount description createdAt status');

    res.status(200).json({
      success: true,
      data: {
        totals,
        breakdown,
        chartData: chartData.map(d => ({ date: d._id, amount: d.amount })),
        history: history.map(h => ({
          id: h._id,
          type: h.type,
          amount: h.amount,
          description: h.description,
          date: h.createdAt,
          isDeduction: deductionTypes.includes(h.type)
        }))
      }
    });

  } catch (error) {
    console.error('Get earnings analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch earnings analytics'
    });
  }
};

// ---------------- CREDITS SYSTEM ----------------

const CreditPackage = require('../../models/CreditPackage');
const CreditTransaction = require('../../models/CreditTransaction');
const { createOrder, verifyPayment } = require('../../services/razorpayService');

/**
 * Purchase Credits (Create Razorpay Order)
 */
const purchaseCredits = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { packageId } = req.body;

    if (!packageId) {
      return res.status(400).json({ success: false, message: 'Package ID is required' });
    }

    const pkg = await CreditPackage.findById(packageId);
    if (!pkg || !pkg.isActive) {
      return res.status(404).json({ success: false, message: 'Credit package not found or inactive' });
    }

    const Settings = require('../../models/Settings');
    const settings = await Settings.findOne();
    const gst = settings && settings.platformGST !== undefined ? settings.platformGST : 18;
    const totalPrice = pkg.price + (pkg.price * gst / 100);

    // Create Razorpay order
    const orderResult = await createOrder(
      totalPrice,
      'INR',
      `CR_${Date.now()}_${vendorId.toString().slice(-6)}`,
      {
        vendorId: vendorId.toString(),
        packageId: packageId.toString(),
        type: 'credit_purchase',
        gst: gst.toString(),
        basePrice: pkg.price.toString()
      }
    );

    if (!orderResult.success) {
      return res.status(500).json({ success: false, message: 'Failed to create payment order' });
    }

    res.status(200).json({
      success: true,
      data: {
        orderId: orderResult.orderId,
        amount: orderResult.amount / 100, // converted back to INR
        currency: orderResult.currency,
        key: process.env.RAZORPAY_KEY_ID,
        packageDetails: pkg
      }
    });
  } catch (error) {
    console.error('Purchase credits error:', error);
    res.status(500).json({ success: false, message: 'Failed to initiate purchase' });
  }
};

/**
 * Verify Credits Purchase (Razorpay callback)
 */
const verifyCreditsPurchase = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, packageId } = req.body;

    const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature' });
    }

    const vendor = await Vendor.findById(vendorId);
    const pkg = await CreditPackage.findById(packageId);

    if (!vendor || !pkg) {
      return res.status(404).json({ success: false, message: 'Vendor or Package not found' });
    }

    // Add credits to wallet
    vendor.wallet.credits = (vendor.wallet.credits || 0) + pkg.creditsAmount;
    await vendor.save();

    // Same GST rate/formula purchaseCredits used to build the Razorpay charge — recomputed here
    // (not read back from Razorpay's notes) so this record can never drift from that source, and
    // persisted so admin's GST reports can actually see what credit sales generated (previously
    // this money was charged for real but left no trace once the order was verified).
    const Settings = require('../../models/Settings');
    const settings = await Settings.findOne();
    const gstPct = settings && settings.platformGST !== undefined ? settings.platformGST : 18;
    const r2 = (n) => parseFloat((Number(n) || 0).toFixed(2));
    const gstAmount = r2(pkg.price * gstPct / 100);

    // Log transaction
    await CreditTransaction.create({
      vendorId: vendor._id,
      type: 'purchase',
      amount: pkg.creditsAmount,
      description: `Purchased ${pkg.creditsAmount} credits`,
      paymentDetails: {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        packageId: pkg._id
      },
      basePrice: pkg.price,
      gstPercentage: gstPct,
      gstAmount,
      totalPaid: r2(pkg.price + gstAmount)
    });

    res.status(200).json({
      success: true,
      message: `${pkg.creditsAmount} credits added successfully!`,
      data: { credits: vendor.wallet.credits }
    });
  } catch (error) {
    console.error('Verify credits purchase error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify purchase' });
  }
};

/**
 * Get Credit History
 */
const getCreditHistory = async (req, res) => {
  try {
    const vendorId = walletVendorId(req);
    const { type } = req.query; // 'purchase', 'expenses', etc.

    let query = { vendorId };
    if (type === 'recharge') query.type = 'purchase';
    else if (type === 'expenses') query.type = { $in: ['lead_deduct', 'lead_freeze'] };
    else if (type === 'penalties') query.type = 'penalty';

    const history = await CreditTransaction.find(query).sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('Get credit history error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch history' });
  }
};

module.exports = {
  getWallet,
  getTransactions,
  recordCashCollection,
  requestSettlement,
  getSettlements,
  getWalletSummary,
  payWorker,
  requestWithdrawal,
  getWithdrawals,
  getEarningsAnalytics,
  purchaseCredits,
  verifyCreditsPurchase,
  getCreditHistory
};
