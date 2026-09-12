const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isWorker } = require('../../middleware/roleMiddleware');
const { deleteWorkerAccount } = require('../../controllers/adminControllers/deletedAccountsController');

// Prepended with /api/workers (see server.js)
router.delete('/profile', authenticate, isWorker, deleteWorkerAccount);

module.exports = router;
