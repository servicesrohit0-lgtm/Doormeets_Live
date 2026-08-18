const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, hasPermission } = require('../../middleware/roleMiddleware');
const {
  getAllOfflineRequests,
  getPendingCount,
  updateOfflineRequest
} = require('../../controllers/adminControllers/adminVendorOfflineRequestController');

router.get('/vendor-offline-requests/count', authenticate, isAdmin, hasPermission('view_vendor_requests'), getPendingCount);
router.get('/vendor-offline-requests', authenticate, isAdmin, hasPermission('view_vendor_requests'), getAllOfflineRequests);
router.patch('/vendor-offline-requests/:id', authenticate, isAdmin, hasPermission('view_vendor_requests'), updateOfflineRequest);

module.exports = router;
