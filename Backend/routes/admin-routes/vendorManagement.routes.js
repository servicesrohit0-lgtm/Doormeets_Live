const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canApproveVendors, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getAllVendors,
  getVendorDetails,
  approveVendor,
  rejectVendor,
  suspendVendor,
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
router.post('/vendors/:id/incentive', authenticate, isAdmin, canZoneEdit, [ body('amount').isFloat({ min: 1 }) ], giveVendorIncentive);

// Wallet Management Routes
router.get('/vendors/wallets', authenticate, isAdmin, getVendorWallets);
router.patch('/vendors/:id/wallet/freeze', authenticate, isAdmin, canZoneEdit, toggleVendorWalletFreeze);
router.post('/vendors/:id/wallet/adjust', authenticate, isAdmin, canZoneEdit, adjustVendorWallet);

router.get('/vendors', authenticate, isAdmin, getAllVendors);
router.post('/vendors', authenticate, isAdmin, canZoneEdit, createVendor);
router.get('/vendors/bookings', authenticate, isAdmin, getAllVendorBookings);
router.get('/vendors/payments', authenticate, isAdmin, getVendorPaymentsSummary);
router.get('/vendors/leaderboard', authenticate, isAdmin, getVendorLeaderboard);
router.get('/vendors/:id', authenticate, isAdmin, getVendorDetails);
router.post('/vendors/:id/approve', authenticate, isAdmin, canApproveVendors, approveVendor);
router.post('/vendors/:id/reject', authenticate, isAdmin, canApproveVendors, rejectVendorValidation, rejectVendor);
router.post('/vendors/:id/suspend', authenticate, isAdmin, canApproveVendors, suspendVendor);
router.patch('/vendors/:id/status', authenticate, isAdmin, canZoneEdit, toggleVendorStatus);
router.delete('/vendors/:id', authenticate, isAdmin, canZoneDelete, deleteVendor);
router.get('/vendors/:id/bookings', authenticate, isAdmin, getVendorBookings);
router.get('/vendors/:id/earnings', authenticate, isAdmin, getVendorEarnings);
router.put('/vendors/:id', authenticate, isAdmin, canZoneEdit, updateVendor);

// Subscription Authority Routes for Admin
router.post('/vendors/:id/subscription/assign', authenticate, isAdmin, canZoneEdit, assignVendorSubscription);
router.post('/vendors/:id/subscription/extend', authenticate, isAdmin, canZoneEdit, extendVendorSubscription);

module.exports = router;
