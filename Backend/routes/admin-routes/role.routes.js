const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isSuperAdmin } = require('../../middleware/roleMiddleware');
const ctrl = require('../../controllers/adminControllers/roleController');

// Roles & Permissions — Super Admin only
router.use(authenticate, isSuperAdmin);

router.get('/catalog', ctrl.getCatalog);
router.get('/', ctrl.listRoles);
router.post('/', ctrl.createRole);
router.get('/:id', ctrl.getRole);
router.put('/:id', ctrl.updateRole);
router.patch('/:id/status', ctrl.toggleRoleStatus);
router.post('/:id/duplicate', ctrl.duplicateRole);
router.delete('/:id', ctrl.deleteRole);

module.exports = router;
