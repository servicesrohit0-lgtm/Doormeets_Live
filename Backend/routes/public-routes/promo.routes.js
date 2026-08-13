const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { applyPromo, getActivePublicPromos } = require('../../controllers/adminControllers/promoController');

// Apply/verify a promo code at checkout. Authenticated: the preview must evaluate the same
// per-user limit the booking will enforce, which needs a userId — and leaving it open let
// anyone probe for valid codes without an account.
router.post('/apply', authenticate, applyPromo);

// Public route to list all active promo codes
router.get('/', getActivePublicPromos);

module.exports = router;
