const express = require('express');
const router = express.Router();
const { getPartnerRegistration, reportProgress } = require('../../controllers/publicControllers/partnerRegistrationController');

router.get('/', getPartnerRegistration);
router.post('/progress', reportProgress);

module.exports = router;
