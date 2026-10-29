const express = require('express');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const c = require('../../controllers/adminControllers/activityLogController');

// Activity Logs & Login History — page "activity_logs" (view / export), see utils/adminAccess.
const router = express.Router();
router.use(authenticate, isAdmin);
router.get('/', c.listActivity);
router.get('/export', c.exportActivity);
router.get('/admins', c.admins);
router.get('/logins', c.listLogins);
router.get('/logins/export', c.exportLogins);

module.exports = router;
