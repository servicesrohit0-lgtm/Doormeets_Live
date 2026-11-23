const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const c = require('../../controllers/vendorControllers/vendorRegistrationController');

// The partner is logged in from the moment their account is created (after the "basic details" page)
router.use(authenticate, isVendor);

router.get('/progress', c.getProgress);
router.put('/city', c.saveCity);
router.put('/work', c.saveWork);
router.put('/extras', c.saveExtras);
router.post('/submit', c.submit);

module.exports = router;
