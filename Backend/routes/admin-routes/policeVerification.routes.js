const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const { getPendingVerifications, approveVerification, rejectVerification, updateVerificationDocument } = require('../../controllers/adminControllers/adminPoliceVerificationController');

// All routes require Admin access
router.use(authenticate);
router.use(isAdmin);

router.get('/', getPendingVerifications);
router.post('/:id/approve', approveVerification);
router.post('/:id/reject', rejectVerification);
router.put('/:id/document', updateVerificationDocument);
router.post('/:id/document', updateVerificationDocument);

module.exports = router;
