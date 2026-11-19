const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, isSuperAdmin } = require('../../middleware/roleMiddleware');
const { getSettings, updateSettings, getLoyaltyAnalytics, listZonePayments, updateZonePayment } = require('../../controllers/adminControllers/settingsController');
const { clearDevelopmentData } = require('../../controllers/adminControllers/developerSettingsController');

const {
  getAllPackagesAdmin,
  createPackage,
  updatePackage,
  deletePackage,
  getCreditPurchaseHistory
} = require('../../controllers/adminControllers/creditPackageController');

// All routes are protected and for admin only
router.use(authenticate, isAdmin);

router.route('/settings')
  .get(getSettings)
  .put(updateSettings);

router.get('/loyalty/analytics', getLoyaltyAnalytics);

// Zone-wise COD / online payment switches (Super Admin)
router.get('/zone-payments', isSuperAdmin, listZonePayments);
router.put('/zone-payments/:zoneId', isSuperAdmin, updateZonePayment);

// Destructive test-data reset. Kept outside normal settings updates and super-admin-only.
router.post('/developer/clear-data', isSuperAdmin, clearDevelopmentData);

// Must be registered before '/credit-packages/:id' below — otherwise Express would try to
// match "history" as an :id.
router.get('/credit-packages/history', getCreditPurchaseHistory);

router.route('/credit-packages')
  .get(getAllPackagesAdmin)
  .post(createPackage);

router.route('/credit-packages/:id')
  .put(updatePackage)
  .delete(deletePackage);

module.exports = router;
