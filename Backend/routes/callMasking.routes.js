const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/authMiddleware');
const { callBookingParty } = require('../controllers/callMaskingController');

const router = express.Router();
const callLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Please wait before trying another call.' }
});

router.post('/bookings/:id/call', authenticate, callLimiter, callBookingParty);

module.exports = router;
