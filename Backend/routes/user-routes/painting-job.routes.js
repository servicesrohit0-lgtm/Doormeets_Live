const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isUser } = require('../../middleware/roleMiddleware');
const ctl = require('../../controllers/paintingJobController');

// The customer's painting work: status, schedule, daily updates, advance / balance payments.
router.use(authenticate, isUser);
router.get('/', ctl.userList);
router.post('/:id/pay/:kind', ctl.userCreateOrder);
router.post('/:id/pay/:kind/verify', ctl.userVerifyPayment);

module.exports = router;
