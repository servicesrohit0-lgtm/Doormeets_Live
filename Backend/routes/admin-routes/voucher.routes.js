const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const { createVoucher, getAllVouchers, updateVoucher, deleteVoucher } = require('../../controllers/adminControllers/voucherController');

// All voucher admin endpoints are protected by admin auth
router.use(authenticate, isAdmin);

router.post('/', canZoneEdit, createVoucher);
router.get('/', getAllVouchers);
router.put('/:id', canZoneEdit, updateVoucher);
router.delete('/:id', canZoneDelete, deleteVoucher);

module.exports = router;
