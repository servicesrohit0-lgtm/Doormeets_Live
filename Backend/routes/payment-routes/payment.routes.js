const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isUser, isVendor } = require('../../middleware/roleMiddleware');
const { blockIfOnlinePaymentDisabled } = require('../../utils/onlinePaymentGuard');
const { isOnlinePaymentDisabledFor } = require('../../utils/onlinePaymentGuard');
const {
  createPaymentOrder,
  verifyPaymentWebhook,
  handleRazorpayWebhook,
  processWalletPayment,
  processRefund,
  getPaymentHistory,
  confirmPayAtHome,
  confirmCashCollection,
  createPlanOrder,
  verifyPlanPayment,
  getUpgradeDetails,
  getPenalty,
  createPenaltyOrder,
  verifyPenaltyPayment
} = require('../../controllers/paymentControllers/paymentController');

// Validation rules
//
// A multi-category checkout settles all of its bookings with one payment, so these endpoints
// accept EITHER a single bookingId or the bookingGroupId that ties those bookings together.
// Exactly one of the two must be present.
const bookingOrGroupValidation = [
  body('bookingId').optional().isMongoId().withMessage('Valid booking ID is required'),
  body('bookingGroupId').optional().isString().trim().notEmpty().withMessage('Valid booking group ID is required'),
  body().custom((_value, { req }) => {
    if (!req.body.bookingId && !req.body.bookingGroupId) {
      throw new Error('Either bookingId or bookingGroupId is required');
    }
    return true;
  })
];

const createOrderValidation = bookingOrGroupValidation;

const verifyPaymentValidation = [
  body('razorpay_order_id').trim().notEmpty().withMessage('Order ID is required'),
  body('razorpay_payment_id').trim().notEmpty().withMessage('Payment ID is required'),
  body('razorpay_signature').trim().notEmpty().withMessage('Signature is required')
];

const walletPaymentValidation = [
  body('bookingId').isMongoId().withMessage('Valid booking ID is required')
];

const refundValidation = [
  body('bookingId').isMongoId().withMessage('Valid booking ID is required'),
  body('amount').optional().isFloat({ min: 0 }).withMessage('Amount must be a positive number')
];

// Routes
// Public by design: authenticity is established from Razorpay's HMAC signature, not a user JWT.
router.post('/webhook', handleRazorpayWebhook);
// Lets the apps hide Razorpay options for accounts that are not allowed to pay online (any logged-in role).
router.get('/online-status', authenticate, async (req, res) => {
  res.json({ success: true, onlinePaymentDisabled: await isOnlinePaymentDisabledFor(req) });
});
router.post('/create-order', authenticate, isUser, blockIfOnlinePaymentDisabled, createOrderValidation, createPaymentOrder);
router.post('/verify', authenticate, isUser, verifyPaymentValidation, verifyPaymentWebhook);
router.post('/wallet', authenticate, isUser, walletPaymentValidation, processWalletPayment);
router.post('/refund', authenticate, isUser, refundValidation, processRefund);
router.post('/pay-at-home', authenticate, isUser, bookingOrGroupValidation, confirmPayAtHome);
router.post('/confirm-cash', authenticate, isVendor, walletPaymentValidation, confirmCashCollection);
router.get('/history', authenticate, isUser, getPaymentHistory);
router.post('/plan/create-order', authenticate, isUser, blockIfOnlinePaymentDisabled, createPlanOrder);
router.post('/plan/verify', authenticate, isUser, verifyPlanPayment);
router.get('/plan/upgrade-details', authenticate, isUser, getUpgradeDetails);
router.get('/penalty', authenticate, isUser, getPenalty);
router.post('/penalty/create-order', authenticate, isUser, createPenaltyOrder);
router.post('/penalty/verify', authenticate, isUser, verifyPenaltyPayment);

module.exports = router;

