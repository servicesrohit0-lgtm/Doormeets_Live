const User = require('../../models/User');
const { validationResult } = require('express-validator');
const { createOrder } = require('../../services/razorpayService');

/**
 * Get wallet balance
 */
const getWalletBalance = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId).select('wallet loyaltyPoints');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.status(200).json({
      success: true,
      data: {
        balance: user.wallet.balance || 0,
        loyaltyPoints: user.loyaltyPoints || 0
      }
    });
  } catch (error) {
    console.error('Get wallet balance error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet balance. Please try again.'
    });
  }
};

/**
 * Add money to wallet
 */
const addMoneyToWallet = async (req, res) => {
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
    const { amount } = req.body;

    // Validate amount
    if (amount < 100) {
      return res.status(400).json({
        success: false,
        message: 'Minimum amount to add is ₹100'
      });
    }

    // Create Razorpay order for wallet top-up
    const orderResult = await createOrder(
      amount,
      'INR',
      `WALLET_${userId}_${Date.now()}`,
      {
        userId: userId.toString(),
        type: 'wallet_topup'
      }
    );

    if (!orderResult.success) {
      return res.status(500).json({
        success: false,
        message: 'Failed to create payment order'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Payment order created successfully',
      data: {
        orderId: orderResult.orderId,
        amount: orderResult.amount / 100,
        currency: orderResult.currency,
        key: process.env.RAZORPAY_KEY_ID
      }
    });
  } catch (error) {
    console.error('Add money to wallet error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create payment order. Please try again.'
    });
  }
};

/**
 * Verify wallet top-up payment
 */
const verifyWalletTopup = async (req, res) => {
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
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      amount
    } = req.body;

    // Verify signature
    const { verifyPayment } = require('../../services/razorpayService');
    const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment signature'
      });
    }

    // Get user
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Add money to wallet
    const previousBalance = user.wallet.balance || 0;
    user.wallet.balance = previousBalance + amount;
    await user.save();

    // Create Transaction Record
    const Transaction = require('../../models/Transaction');
    await Transaction.create({
      userId: user._id,
      type: 'credit',
      amount: amount,
      status: 'completed',
      paymentMethod: 'razorpay', // or online
      description: 'Wallet Top-up',
      balanceBefore: previousBalance,
      balanceAfter: user.wallet.balance,
      referenceId: razorpay_payment_id,
      metadata: {
        orderId: razorpay_order_id,
        signature: razorpay_signature
      }
    });

    res.status(200).json({
      success: true,
      message: 'Money added to wallet successfully',
      data: {
        balance: user.wallet.balance
      }
    });
  } catch (error) {
    console.error('Verify wallet topup error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add money to wallet. Please try again.'
    });
  }
};

/**
 * Helper to calculate chronological running balance for all transactions of a user.
 */
const calculateUserRunningBalances = async (userId) => {
  const Transaction = require('../../models/Transaction');
  const allTxns = await Transaction.find({ userId }).sort({ createdAt: 1 });
  let currentBal = 0;
  const balanceMap = new Map();
  const bulkOps = [];

  for (const t of allTxns) {
    const isLoyalty = t.metadata?.type === 'loyalty_points' || 
      (typeof t.description === 'string' && t.description.toLowerCase().includes('loyalty points'));
    let change = 0;

    if (!isLoyalty) {
      if (t.type === 'credit' && (t.paymentMethod === 'wallet' || t.paymentMethod === 'system' || t.paymentMethod === 'razorpay')) {
        change = t.amount;
      } else if (t.type === 'refund') {
        change = t.amount;
      } else if (t.type === 'debit' && t.paymentMethod === 'wallet') {
        change = -t.amount;
      } else if (t.type === 'payment' && t.paymentMethod === 'wallet') {
        change = -t.amount;
      }
    }

    currentBal = parseFloat((currentBal + change).toFixed(2));
    const effectiveBal = (t.balanceAfter !== undefined && t.balanceAfter !== null && t.balanceAfter > 0)
      ? t.balanceAfter
      : currentBal;

    balanceMap.set(t._id.toString(), effectiveBal);

    // If balanceAfter in DB was 0 or null, update it in DB
    if ((!t.balanceAfter || t.balanceAfter === 0) && effectiveBal > 0) {
      bulkOps.push({
        updateOne: {
          filter: { _id: t._id },
          update: { $set: { balanceAfter: effectiveBal } }
        }
      });
    }
  }

  if (bulkOps.length > 0) {
    Transaction.bulkWrite(bulkOps).catch(err => {
      console.error('[calculateUserRunningBalances] bulkWrite error:', err.message);
    });
  }

  return balanceMap;
};

/**
 * Transaction types that are relevant to the customer's wallet view.
 * Everything else (vendor earnings, admin dues, commissions, settlements, etc.)
 * is internal accounting and must not leak to the customer.
 */
const USER_VISIBLE_TX_TYPES = [
  'credit',       // wallet top-up, voucher, referral bonus, cashback
  'debit',        // wallet payment for booking
  'refund',       // cancellation / no-vendor refund
  'payment',      // online payment recorded against user
  'penalty',      // loyalty-point cancellation penalty
];

/**
 * Strips internal accounting jargon from a transaction description so the
 * customer only sees clear, consumer-friendly text.
 *
 * Handles both existing DB records and any future descriptions that might
 * accidentally include vendor/admin terms.
 */
const sanitizeDescriptionForUser = (description, txnType) => {
  if (!description) {
    // Fallback: produce a generic label from the type
    const fallbacks = {
      credit: 'Wallet credit',
      debit: 'Wallet payment',
      refund: 'Refund to wallet',
      payment: 'Payment',
      penalty: 'Penalty applied',
    };
    return fallbacks[txnType] || 'Transaction';
  }

  let cleaned = description;

  // Remove parenthesized internal breakdowns
  // e.g. "(Cash collected: ₹500, Vendor Profit: ₹400)"  or  "(cancelled)"  etc.
  cleaned = cleaned.replace(/\s*\((?:Cash collected|Vendor Profit|Admin Due|Admin|Vendor)[^)]*\)/gi, '');

  // Remove standalone internal terms and anything after them on the same segment
  // e.g. "COD Admin Due of ₹120 recorded for booking #1234 …" → "Payment recorded for booking #1234"
  cleaned = cleaned.replace(/COD\s*Admin\s*Due\s*of\s*₹[\d,.]+\s*(recorded\s*)?/gi, 'Payment ');
  cleaned = cleaned.replace(/Online payment collection of ₹[\d,.]+\s*(recorded\s*)?/gi, 'Payment ');

  // Strip any remaining "Vendor Profit", "Admin Due", "Vendor Share", "Admin Commission",
  // "Company Revenue", "Platform Fee" fragments
  cleaned = cleaned.replace(/\b(Vendor\s*Profit|Admin\s*Due|Vendor\s*Share|Admin\s*Commission|Company\s*Revenue|Platform\s*Fee|Admin\s*Incentive|Admin\s*Credit|Admin\s*Debit|Admin\s*adjustment)[:\s]*/gi, '');

  // Clean up status suffixes like "(cancelled)" or "(no_vendors)" to friendlier text
  cleaned = cleaned.replace(/\(cancelled\)/gi, '(Booking cancelled)');
  cleaned = cleaned.replace(/\(no_vendors\)/gi, '(No service provider found)');

  // Collapse extra whitespace
  cleaned = cleaned.replace(/\s{2,}/g, ' ').trim();

  return cleaned || 'Transaction';
};

/**
 * Maps raw DB transaction types to customer-friendly labels shown in the UI.
 */
const friendlyTypeLabel = (type) => {
  const map = {
    credit: 'credit',
    debit: 'debit',
    refund: 'refund',
    payment: 'payment',
    penalty: 'penalty',
  };
  return map[type] || type;
};

/**
 * Get wallet transaction history
 */
const getWalletTransactions = async (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 20 } = req.query;

    const Transaction = require('../../models/Transaction');

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Only fetch transaction types relevant to the customer. Loyalty-point earn/redeem rows
    // reuse the same 'credit'/'debit' types as real ₹ wallet movements (see
    // calculateUserRunningBalances's identical isLoyalty check above) — they belong in the
    // Loyalty Points history, not this ₹ wallet ledger, so they're excluded here by the same
    // metadata flag / description fallback.
    const filter = {
      userId,
      type: { $in: USER_VISIBLE_TX_TYPES },
      'metadata.type': { $ne: 'loyalty_points' },
      description: { $not: /loyalty points/i }
    };

    // Get transactions
    const transactions = await Transaction.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count
    const total = await Transaction.countDocuments(filter);

    // Check if any returned transactions are missing balanceAfter or have balanceAfter === 0
    let balanceMap = null;
    const hasZeroOrMissing = transactions.some(t => t.balanceAfter === undefined || t.balanceAfter === null || t.balanceAfter === 0);
    if (hasZeroOrMissing) {
      balanceMap = await calculateUserRunningBalances(userId);
    }

    // Format transactions — sanitise descriptions and type labels
    const formattedTransactions = transactions.map(txn => {
      let balanceAfter = txn.balanceAfter;
      if (balanceMap && balanceMap.has(txn._id.toString())) {
        balanceAfter = balanceMap.get(txn._id.toString());
      }
      return {
        id: txn._id,
        type: friendlyTypeLabel(txn.type),
        amount: txn.amount,
        description: sanitizeDescriptionForUser(txn.description, txn.type),
        date: txn.createdAt,
        status: txn.status,
        balanceAfter: balanceAfter !== undefined && balanceAfter !== null ? balanceAfter : 0
      };
    });

    res.status(200).json({
      success: true,
      data: formattedTransactions,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get wallet transactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transaction history. Please try again.'
    });
  }
};

module.exports = {
  getWalletBalance,
  addMoneyToWallet,
  verifyWalletTopup,
  getWalletTransactions
};
