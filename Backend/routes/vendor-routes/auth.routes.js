const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const {
  sendOTP,
  sendRegisterOTP,
  verifyRegisterOTP,
  register,
  login,
  logout,
  verifyLogin,
  getRegistrationStatus,
  checkStatus,
  loginWithPasscode,
  setPasscode
} = require('../../controllers/vendorControllers/vendorAuthController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');

// Validation rules
const sendOTPValidation = [
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits'),
  body('email').optional({ nullable: true, checkFalsy: true }).isEmail().withMessage('Please provide a valid email')
];

const verifyLoginValidation = [
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits')
];

const registerValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits'),
];

const registerOTPValidation = [
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits')
];

const verifyRegisterOTPValidation = [
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits')
];

const loginValidation = [
  body('phone').trim().notEmpty().withMessage('Phone number is required').isLength({ min: 10, max: 10 }).withMessage('Phone number must be 10 digits'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits'),
  body('token').trim().notEmpty().withMessage('Verification token is required')
];

// Routes
router.post('/check-status', checkStatus);
router.post('/login-with-passcode', loginWithPasscode);
router.post('/set-passcode', setPasscode);
router.post('/send-otp', sendOTPValidation, sendOTP);
router.post('/register/send-otp', registerOTPValidation, sendRegisterOTP);
router.post('/register/verify-otp', verifyRegisterOTPValidation, verifyRegisterOTP);
router.post('/verify-login', verifyLoginValidation, verifyLogin); // New Unified Entry
router.post('/register', registerValidation, register);
// the step-by-step partner registration, sent in one piece from its last page
router.post('/register-partner', require('../../controllers/vendorControllers/vendorRegistrationController').registerPartner);
router.post('/login', loginValidation, login);
router.post('/refresh-token', require('../../controllers/vendorControllers/vendorAuthController').refreshToken);
router.post('/logout', authenticate, isVendor, logout);
router.get('/registration-status/:vendorId', getRegistrationStatus);
router.post('/accept-privacy-policy', authenticate, isVendor, require('../../controllers/publicControllers/vendorPrivacyPolicyController').acceptVendorPrivacyPolicy);

module.exports = router;

