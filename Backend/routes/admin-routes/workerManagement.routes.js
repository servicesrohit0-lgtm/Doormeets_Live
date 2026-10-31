const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canApproveWorkers, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const { workerInScope } = require('../../middleware/recordScope');
const {
  getAllWorkers,
  getWorkerDetails,
  approveWorker,
  rejectWorker,
  suspendWorker,
  getWorkerJobs,
  getWorkerEarnings,
  payWorker,
  getAllWorkerJobs,
  getWorkerPaymentsSummary,
  toggleWorkerStatus,
  deleteWorker,
  createWorker,
  updateWorker,
  getVendorCategories
} = require('../../controllers/adminControllers/adminWorkerController');

// Validation rules
const rejectWorkerValidation = [
  body('reason').optional().trim()
];

const payWorkerValidation = [
  body('amount').isNumeric().withMessage('Amount must be a number'),
  body('reference').optional().trim(),
  body('notes').optional().trim()
];

// Routes
router.get('/workers', authenticate, isAdmin, getAllWorkers);
router.post('/workers', authenticate, isAdmin, canZoneEdit, createWorker); // New
router.put('/workers/:id', authenticate, isAdmin, workerInScope, canApproveWorkers, updateWorker); // Edit/Update Worker
router.get('/workers/jobs', authenticate, isAdmin, getAllWorkerJobs);
router.get('/workers/payments', authenticate, isAdmin, getWorkerPaymentsSummary);
router.get('/workers/vendor/:vendorId/categories', authenticate, isAdmin, getVendorCategories);
router.get('/workers/:id', authenticate, isAdmin, workerInScope, getWorkerDetails);
router.post('/workers/:id/approve', authenticate, isAdmin, workerInScope, canApproveWorkers, approveWorker);
router.post('/workers/:id/reject', authenticate, isAdmin, workerInScope, canApproveWorkers, rejectWorkerValidation, rejectWorker);
router.post('/workers/:id/suspend', authenticate, isAdmin, workerInScope, canApproveWorkers, suspendWorker);
router.post('/workers/:id/pay', authenticate, isAdmin, workerInScope, payWorkerValidation, payWorker);
router.patch('/workers/:id/status', authenticate, isAdmin, workerInScope, toggleWorkerStatus); // isActive toggle — allowed for any admin
router.delete('/workers/:id', authenticate, isAdmin, workerInScope, canZoneDelete, deleteWorker); // New
router.get('/workers/:id/jobs', authenticate, isAdmin, workerInScope, getWorkerJobs);
router.get('/workers/:id/earnings', authenticate, isAdmin, workerInScope, getWorkerEarnings);

module.exports = router;
