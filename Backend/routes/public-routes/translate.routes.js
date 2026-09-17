const express = require('express');
const router = express.Router();
const { translateTexts } = require('../../controllers/publicControllers/translateController');

/**
 * @route   POST /api/public/translate
 * @desc    Translate a batch of UI strings via Google Cloud Translation API (cached in Mongo)
 * @access  Public
 */
router.post('/', translateTexts);

module.exports = router;
