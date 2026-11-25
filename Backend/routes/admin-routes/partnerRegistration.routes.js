const express = require('express');
const router = express.Router();
const { getConfig, saveConfig, listIncomplete } = require('../../controllers/adminControllers/adminPartnerRegistrationController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');

router.use(authenticate);
router.use(isAdmin);

router.route('/').get(getConfig).put(saveConfig);
router.get('/incomplete', listIncomplete);

module.exports = router;
