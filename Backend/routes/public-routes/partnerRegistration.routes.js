const express = require('express');
const router = express.Router();
const { getPartnerRegistration } = require('../../controllers/publicControllers/partnerRegistrationController');

router.get('/', getPartnerRegistration);

module.exports = router;
