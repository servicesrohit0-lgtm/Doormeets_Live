const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const { getHeatmapOverview } = require('../../controllers/adminControllers/adminHeatmapController');

router.use(authenticate, isAdmin);

// Supply (vendor coverage) vs demand (bookings) grid, plus the ranked under-served areas.
router.get('/overview', getHeatmapOverview);

module.exports = router;
