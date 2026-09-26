const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getAllUsers,
  getUserDetails,
  updateUserDetails,
  toggleUserStatus,
  deleteUser,
  getUserBookings,
  getUserWalletTransactions,
  getAllUserBookings,
  getReferralStats,
  getReferralsList
} = require('../../controllers/adminControllers/adminUserController');

// Validation rules
const toggleStatusValidation = [
  body('isActive').isBoolean().withMessage('isActive must be a boolean')
];

// Routes
router.get('/users', authenticate, isAdmin, getAllUsers);
router.get('/users/bookings', authenticate, isAdmin, getAllUserBookings);
router.get('/users/referral/stats', authenticate, isAdmin, getReferralStats);
router.get('/users/referrals/list', authenticate, isAdmin, getReferralsList);
router.get('/users/:id', authenticate, isAdmin, getUserDetails);
router.put('/users/:id', authenticate, isAdmin, canZoneEdit, updateUserDetails);
router.put('/users/:id/status', authenticate, isAdmin, canZoneEdit, toggleStatusValidation, toggleUserStatus);
router.delete('/users/:id', authenticate, isAdmin, canZoneDelete, deleteUser);
router.get('/users/:id/bookings', authenticate, isAdmin, getUserBookings);
router.get('/users/:id/wallet', authenticate, isAdmin, getUserWalletTransactions);

module.exports = router;

