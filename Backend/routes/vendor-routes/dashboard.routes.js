const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const {
  getDashboardStats,
  getRevenueAnalytics,
  getWorkerPerformance,
  getServicePerformance,
  getActiveBanners
} = require('../../controllers/vendorControllers/vendorDashboardController');
const { checkSubscription } = require('../../middleware/roleMiddleware');

// Routes
// stats/banners deliberately NOT behind checkSubscription — the dashboard itself must load for a
// vendor without an active subscription so they can see the locked Subscription/Training tiles
// and the renewal popup, instead of being redirected away before ever seeing the page.
router.get('/dashboard/stats', authenticate, isVendor, getDashboardStats);
router.get('/dashboard/revenue', authenticate, isVendor, checkSubscription, getRevenueAnalytics);
router.get('/dashboard/workers', authenticate, isVendor, checkSubscription, getWorkerPerformance);
router.get('/dashboard/services', authenticate, isVendor, checkSubscription, getServicePerformance);
router.get('/dashboard/banners', authenticate, isVendor, getActiveBanners);

module.exports = router;


