const express = require('express');
const router = express.Router();
const { getPolicy, savePolicy } = require('../../controllers/adminControllers/adminVendorPrivacyPolicyController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');

router.use(authenticate);
router.use(isAdmin);

router.route('/').get(getPolicy).put(savePolicy);

module.exports = router;
