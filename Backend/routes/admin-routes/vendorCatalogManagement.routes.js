const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getAllVendorServices,
  createVendorService,
  updateVendorService,
  deleteVendorService,
  getAllVendorParts,
  createVendorPart,
  updateVendorPart,
  deleteVendorPart,
  getAddonsForService
} = require('../../controllers/adminControllers/vendorCatalogController');

// Vendor Service Routes
router.get('/vendor-services', authenticate, isAdmin, getAllVendorServices);
router.post('/vendor-services', authenticate, isAdmin, canZoneEdit, createVendorService);
router.put('/vendor-services/:id', authenticate, isAdmin, canZoneEdit, updateVendorService);
router.delete('/vendor-services/:id', authenticate, isAdmin, canZoneDelete, deleteVendorService);

// Vendor Part Routes
router.get('/vendor-parts', authenticate, isAdmin, getAllVendorParts);
router.post('/vendor-parts', authenticate, isAdmin, canZoneEdit, createVendorPart);
router.put('/vendor-parts/:id', authenticate, isAdmin, canZoneEdit, updateVendorPart);
router.delete('/vendor-parts/:id', authenticate, isAdmin, canZoneDelete, deleteVendorPart);

// Get addons for a specific service (Accessible by Admin and Vendor)
router.get('/vendor-catalog/addons-for-service/:serviceId', authenticate, getAddonsForService);

module.exports = router;
