const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, isSuperAdmin } = require('../../middleware/roleMiddleware');
const { getDeletedAccounts, getDeletedAccountHistory, permanentlyDeleteAccount } = require('../../controllers/adminControllers/deletedAccountsController');

// Admin only routes
router.use(authenticate, isAdmin);

router.get('/deleted-accounts', getDeletedAccounts);
router.get('/deleted-accounts/:role/:id/history', getDeletedAccountHistory);
// Irreversible, and not zone-scoped — Super Admin only.
router.delete('/deleted-accounts/:role/:id', isSuperAdmin, permanentlyDeleteAccount);

module.exports = router;
