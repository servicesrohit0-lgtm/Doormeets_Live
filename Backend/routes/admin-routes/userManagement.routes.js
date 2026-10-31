const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  createUser,
  getAllUsers,
  getUserDetails,
  updateUserDetails,
  toggleUserStatus,
  deleteUser,
  getUserBookings,
  getUserWalletTransactions,
  adjustUserWallet,
  getAllUserBookings,
  getReferralStats,
  getReferralsList
} = require('../../controllers/adminControllers/adminUserController');

// Validation rules
const toggleStatusValidation = [
  body('isActive').isBoolean().withMessage('isActive must be a boolean')
];

const createUserValidation = [
  body('name').trim().isLength({ min: 2, max: 60 }).withMessage('Name must be between 2 and 60 characters'),
  body('phone').customSanitizer((value) => String(value || '').replace(/\D/g, '').slice(-10))
    .matches(/^\d{10}$/).withMessage('Enter a valid 10-digit phone number'),
  body('email').optional({ nullable: true, checkFalsy: true }).trim().isEmail().withMessage('Enter a valid email address')
];

// Routes
router.get('/users', authenticate, isAdmin, getAllUsers);
router.post('/users', authenticate, isAdmin, canZoneEdit, createUserValidation, createUser);
router.get('/users/bookings', authenticate, isAdmin, getAllUserBookings);
router.get('/users/referral/stats', authenticate, isAdmin, getReferralStats);
router.get('/users/referrals/list', authenticate, isAdmin, getReferralsList);
router.get('/users/:id', authenticate, isAdmin, getUserDetails);
router.put('/users/:id', authenticate, isAdmin, canZoneEdit, updateUserDetails);
router.put('/users/:id/status', authenticate, isAdmin, canZoneEdit, toggleStatusValidation, toggleUserStatus);
router.delete('/users/:id', authenticate, isAdmin, canZoneDelete, deleteUser);
router.get('/users/:id/bookings', authenticate, isAdmin, getUserBookings);
router.get('/users/:id/wallet', authenticate, isAdmin, getUserWalletTransactions);
router.post('/users/:id/wallet/adjust', authenticate, isAdmin, canZoneEdit, adjustUserWallet);

module.exports = router;

