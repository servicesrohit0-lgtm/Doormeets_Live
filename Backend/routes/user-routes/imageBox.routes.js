const express = require('express');
const router = express.Router();
const { getActiveImageBoxes } = require('../../controllers/userControllers/userImageBoxController');

router.get('/active', getActiveImageBoxes);

module.exports = router;
