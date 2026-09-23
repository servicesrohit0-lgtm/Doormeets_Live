const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, hasPermission, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  createPromo,
  getAllPromos,
  updatePromo,
  deletePromo,
  getPromoAnalytics,
  getPromoUsageHistory,
  getServiceEarning,
  getPromoMarginPreview
} = require('../../controllers/adminControllers/promoController');

// All routes require authentication, admin role and promo management permission
router.use(authenticate, isAdmin, hasPermission('manage_promos'));

// Fixed paths before /:id so they're never swallowed by a param route.
router.get('/analytics', getPromoAnalytics);
router.get('/usage-history', getPromoUsageHistory);
router.get('/service-earning/:serviceId', getServiceEarning);
router.get('/margin-preview', getPromoMarginPreview);

router.post('/', canZoneEdit, createPromo);
router.get('/', getAllPromos);
router.put('/:id', canZoneEdit, updatePromo);
router.delete('/:id', canZoneDelete, deletePromo);

module.exports = router;
