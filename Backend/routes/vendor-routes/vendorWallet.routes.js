const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const {
  getWallet,
  getTransactions,
  recordCashCollection,
  requestSettlement,
  getSettlements,
  getWalletSummary,
  payWorker,
  requestWithdrawal,
  getWithdrawals
} = require('../../controllers/vendorControllers/vendorWalletController');

// Validation rules
const payWorkerValidation = [
  body('bookingId').notEmpty().withMessage('Booking ID is required'),
  body('amount').isNumeric().withMessage('Amount must be a number'),
  body('notes').optional().trim()
];

// Validation rules
const cashCollectionValidation = [
  body('bookingId').notEmpty().withMessage('Booking ID is required'),
  body('amount').isFloat({ min: 1 }).withMessage('Valid amount is required')
];

const settlementValidation = [
  body('amount').isFloat({ min: 0.01 }).withMessage('Valid amount is required'),
  body('paymentMethod').optional().isIn(['upi', 'bank_transfer', 'cash', 'other']).withMessage('Invalid payment method'),
  body('paymentReference')
    .trim()
    .notEmpty().withMessage('Payment reference is required')
    .isLength({ min: 8, max: 30 }).withMessage('Payment reference must be between 8 and 30 characters')
    .matches(/^[a-zA-Z0-9\-_/]+$/).withMessage('Payment reference can only contain letters, numbers, hyphens, and slashes')
    .custom((value, { req }) => {
      if (/^(.)\1+$/.test(value)) {
        throw new Error('Please enter a valid, non-repeating reference number');
      }
      if (req.body.paymentMethod === 'upi' && /^\d+$/.test(value) && value.length !== 12) {
        throw new Error('Numeric UPI UTR must be exactly 12 digits');
      }
      return true;
    }),
  body('paymentProof')
    .trim()
    .notEmpty().withMessage('Payment screenshot is required')
];

// Routes
// Get wallet with ledger balance
router.get('/wallet', authenticate, isVendor, getWallet);

// Get wallet summary for dashboard
router.get('/wallet/summary', authenticate, isVendor, getWalletSummary);

// Get transaction history/ledger
router.get('/wallet/transactions', authenticate, isVendor, getTransactions);

// Record cash collection (creates negative entry - vendor owes admin)
router.post('/wallet/cash-collection', authenticate, isVendor, cashCollectionValidation, recordCashCollection);

// Request settlement (vendor pays admin)
router.post('/wallet/settlement', authenticate, isVendor, settlementValidation, requestSettlement);

// Pay worker for a booking
router.post('/wallet/pay-worker', authenticate, isVendor, payWorkerValidation, payWorker);

// Get settlement history
router.get('/wallet/settlements', authenticate, isVendor, getSettlements);

// Request withdrawal (vendor withdraws earnings)
router.post('/withdraw', authenticate, isVendor, [
  body('amount').isFloat({ min: 1 }).withMessage('Valid amount is required'),
  body('bankDetails').optional().isObject()
], requestWithdrawal);

// Get withdrawal history
router.get('/wallet/withdrawals', authenticate, isVendor, getWithdrawals);

module.exports = router;
