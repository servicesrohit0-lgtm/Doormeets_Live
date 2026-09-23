const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getVendorDashboard,
  addBanner,
  updateBanner,
  deleteBanner,
} = require('../../controllers/adminControllers/vendorDashboardController');

// GET full config
router.get('/', authenticate, isAdmin, getVendorDashboard);

// Banners/Media
router.post('/banners', authenticate, isAdmin, canZoneEdit, addBanner);
router.put('/banners/:bannerId', authenticate, isAdmin, canZoneEdit, updateBanner);
router.delete('/banners/:bannerId', authenticate, isAdmin, canZoneDelete, deleteBanner);

module.exports = router;
