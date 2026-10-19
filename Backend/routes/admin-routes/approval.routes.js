const express = require('express');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const c = require('../../controllers/adminControllers/approvalController');

// Maker-checker approvals — every admin; the controller shows each admin only their own share.
const router = express.Router();
router.use(authenticate, isAdmin);
router.get('/', c.list);
router.get('/count', c.count);
router.get('/:id', c.getOne);
router.post('/:id/approve', c.approve);
router.post('/:id/reject', c.reject);
router.post('/:id/cancel', c.cancel);

module.exports = router;
