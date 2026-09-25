const express = require('express');
const router = express.Router();
const { getVendorPrivacyPolicy } = require('../../controllers/publicControllers/vendorPrivacyPolicyController');

router.get('/', getVendorPrivacyPolicy);

module.exports = router;
