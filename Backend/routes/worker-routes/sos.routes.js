const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isWorker } = require('../../middleware/roleMiddleware');
const { triggerWorkerSOS } = require('../../controllers/userControllers/sosController');

// Prepended with /api/workers (see server.js)
router.post('/sos', authenticate, isWorker, triggerWorkerSOS);

module.exports = router;
