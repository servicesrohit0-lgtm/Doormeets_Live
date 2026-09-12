const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const { requireTrainingComplete } = require('../../middleware/trainingMiddleware');
const { getProfile, updateProfile, updateAddress, updateLocation, updateStatus } = require('../../controllers/vendorControllers/vendorProfileController');
const {
  getMyOfflineRequests,
  submitOfflineRequest,
  submitOfflineRequestBatch,
  cancelMyOfflineRequest
} = require('../../controllers/vendorControllers/vendorOfflineRequestController');
const { triggerVendorSOS } = require('../../controllers/userControllers/sosController');

// Validation rules
const updateProfileValidation = [
  body('name').optional().trim().isLength({ min: 2, max: 50 }).withMessage('Name must be between 2 and 50 characters'),
  body('businessName').optional().trim().isLength({ max: 100 }).withMessage('Business name must be less than 100 characters')
];

const updateAddressValidation = [
  body('fullAddress').notEmpty().trim().withMessage('Full address is required'),
  body('lat').notEmpty().isFloat().withMessage('Valid latitude is required'),
  body('lng').notEmpty().isFloat().withMessage('Valid longitude is required')
];

// Routes
router.get('/profile', authenticate, isVendor, getProfile);
router.put('/profile', authenticate, isVendor, updateProfileValidation, updateProfile);
router.put('/address', authenticate, isVendor, updateAddressValidation, updateAddress);
router.put('/profile/location', authenticate, isVendor, updateLocation);
router.put('/status', authenticate, isVendor, requireTrainingComplete, updateStatus);

const offlineRequestValidation = [
  body('type').isIn(['full_day', 'hours']).withMessage('Type must be full_day or hours'),
  body('startDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('startDate must be YYYY-MM-DD'),
  body('endDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('endDate must be YYYY-MM-DD'),
  body('startTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):([0-5]\d)$/).withMessage('startTime must be HH:mm'),
  body('endTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):([0-5]\d)$/).withMessage('endTime must be HH:mm'),
  body('reason').optional().trim().isLength({ max: 500 })
];

const offlineRequestBatchValidation = [
  body('startDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('startDate must be YYYY-MM-DD'),
  body('slotStarts').isArray({ min: 1 }).withMessage('Select at least one slot'),
  body('reason').optional().trim().isLength({ max: 500 })
];

router.get('/offline-requests', authenticate, isVendor, getMyOfflineRequests);
router.post('/offline-requests', authenticate, isVendor, offlineRequestValidation, submitOfflineRequest);
router.post('/offline-requests/batch', authenticate, isVendor, offlineRequestBatchValidation, submitOfflineRequestBatch);
router.delete('/offline-requests/:id', authenticate, isVendor, cancelMyOfflineRequest);

router.post('/profile/sos', authenticate, isVendor, triggerVendorSOS);
const { deleteVendorAccount } = require('../../controllers/adminControllers/deletedAccountsController');
router.delete('/profile', authenticate, isVendor, deleteVendorAccount);

module.exports = router;


