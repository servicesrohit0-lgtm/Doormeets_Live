const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canApproveVendors, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const { vendorInScope } = require('../../middleware/recordScope');
const {
  getAllVendors,
  getVendorDetails,
  approveVendor,
  rejectVendor,
  suspendVendor,
  addVendorStrike,
  getVendorBookings,
  getVendorEarnings,
  getAllVendorBookings,
  getVendorPaymentsSummary,
  toggleVendorStatus,
  deleteVendor,
  getVendorIncentiveStats,
  giveVendorIncentive,
  getIncentiveHistory,
  getVendorWallets,
  toggleVendorWalletFreeze,
  adjustVendorWallet,
  updateVendor,
  createVendor,
  getVendorLeaderboard,
  assignVendorSubscription,
  extendVendorSubscription
} = require('../../controllers/adminControllers/adminVendorController');

// Validation rules
const rejectVendorValidation = [
  body('reason').optional().trim()
];

// Routes
router.get('/vendors/incentives/stats', authenticate, isAdmin, getVendorIncentiveStats);
router.get('/vendors/incentives/history', authenticate, isAdmin, getIncentiveHistory);
router.post('/vendors/:id/incentive', authenticate, isAdmin, vendorInScope, canZoneEdit, [ body('amount').isFloat({ min: 1 }) ], giveVendorIncentive);

// Wallet Management Routes
router.get('/vendors/wallets', authenticate, isAdmin, getVendorWallets);
router.patch('/vendors/:id/wallet/freeze', authenticate, isAdmin, vendorInScope, canZoneEdit, toggleVendorWalletFreeze);
router.post('/vendors/:id/wallet/adjust', authenticate, isAdmin, vendorInScope, canZoneEdit, adjustVendorWallet);

// Read-only view of one vendor's wallet + history, served by the vendor's own wallet handlers so the
// admin sees exactly what the vendor sees in their app.
const mongoose = require('mongoose');
const { isVendorInScope } = require('../../utils/adminFilterHelper');
const { getWallet, getTransactions, getCreditHistory } = require('../../controllers/vendorControllers/vendorWalletController');
const asWalletVendor = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid vendor' });
    }
    if (!(await isVendorInScope(req.user, req.params.id))) {
      return res.status(403).json({ success: false, message: 'This vendor is outside your zone' });
    }
    req.walletVendorId = req.params.id;
    next();
  } catch (error) {
    console.error('Admin vendor wallet scope check error:', error);
    res.status(500).json({ success: false, message: 'Failed to load wallet' });
  }
};
router.get('/vendors/:id/wallet', authenticate, isAdmin, vendorInScope, asWalletVendor, getWallet);
router.get('/vendors/:id/wallet/transactions', authenticate, isAdmin, vendorInScope, asWalletVendor, getTransactions);
router.get('/vendors/:id/wallet/credit-history', authenticate, isAdmin, vendorInScope, asWalletVendor, getCreditHistory);

router.get('/vendors', authenticate, isAdmin, getAllVendors);
router.post('/vendors', authenticate, isAdmin, canZoneEdit, createVendor);
router.get('/vendors/bookings', authenticate, isAdmin, getAllVendorBookings);
router.get('/vendors/payments', authenticate, isAdmin, getVendorPaymentsSummary);
router.get('/vendors/leaderboard', authenticate, isAdmin, getVendorLeaderboard);
router.get('/vendors/:id', authenticate, isAdmin, vendorInScope, getVendorDetails);
router.post('/vendors/:id/approve', authenticate, isAdmin, vendorInScope, canApproveVendors, approveVendor);
router.post('/vendors/:id/reject', authenticate, isAdmin, vendorInScope, canApproveVendors, rejectVendorValidation, rejectVendor);
router.post('/vendors/:id/suspend', authenticate, isAdmin, vendorInScope, canApproveVendors, suspendVendor);
router.post(
  '/vendors/:id/strikes',
  authenticate,
  isAdmin,
  vendorInScope,
  canZoneEdit,
  [body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 500 }).withMessage('Strike reason cannot exceed 500 characters.')],
  addVendorStrike
);
router.patch('/vendors/:id/status', authenticate, isAdmin, vendorInScope, canZoneEdit, toggleVendorStatus);
router.delete('/vendors/:id', authenticate, isAdmin, vendorInScope, canZoneDelete, deleteVendor);
router.get('/vendors/:id/bookings', authenticate, isAdmin, vendorInScope, getVendorBookings);
router.get('/vendors/:id/earnings', authenticate, isAdmin, vendorInScope, getVendorEarnings);
router.put('/vendors/:id', authenticate, isAdmin, vendorInScope, canZoneEdit, updateVendor);

// Subscription Authority Routes for Admin
router.post('/vendors/:id/subscription/assign', authenticate, isAdmin, vendorInScope, canZoneEdit, assignVendorSubscription);
router.post('/vendors/:id/subscription/extend', authenticate, isAdmin, vendorInScope, canZoneEdit, extendVendorSubscription);

module.exports = router;
