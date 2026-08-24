const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const VendorServiceCatalog = require('../../models/VendorServiceCatalog');
const VendorPartsCatalog = require('../../models/VendorPartsCatalog');

// A vendor may serve more than one zone (zoneIds) — the older single zoneId is kept in sync with
// it (see Vendor.js) so this falls back to that for a vendor whose zoneIds hasn't been set yet.
// An add-on with an empty zoneIds is unrestricted (visible everywhere), matching how
// Category.zoneIds already works.
const zoneVisibilityFilter = (user) => {
  const assignedZones = (Array.isArray(user?.zoneIds) && user.zoneIds.length > 0)
    ? user.zoneIds
    : (user?.zoneId ? [user.zoneId] : []);
  return {
    $or: [
      { zoneIds: { $exists: false } },
      { zoneIds: { $size: 0 } },
      { zoneIds: { $in: assignedZones } }
    ]
  };
};

/**
 * Get all vendor services for catalog
 * GET /api/vendors/catalog/services
 */
router.get('/services', authenticate, isVendor, async (req, res) => {
  try {
    const services = await VendorServiceCatalog.find({ status: 'active', ...zoneVisibilityFilter(req.user) })
      .populate('categoryId', 'title')
      .sort({ name: 1 });
    res.status(200).json({ success: true, services });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch services catalog' });
  }
});

/**
 * Get all vendor parts for catalog
 * GET /api/vendors/catalog/parts
 */
router.get('/parts', authenticate, isVendor, async (req, res) => {
  try {
    const parts = await VendorPartsCatalog.find({ status: 'active', ...zoneVisibilityFilter(req.user) })
      .populate('categoryId', 'title')
      .sort({ name: 1 });
    res.status(200).json({ success: true, parts });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch parts catalog' });
  }
});

module.exports = router;
