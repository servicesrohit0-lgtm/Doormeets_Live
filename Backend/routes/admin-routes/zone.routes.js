const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, isSuperAdmin } = require('../../middleware/roleMiddleware');
const {
  createZone,
  getZones,
  getZoneById,
  updateZone,
  deleteZone
} = require('../../controllers/adminControllers/zoneController');

// Protect all routes to only Admin users
router.use(authenticate, isAdmin);

// Reading is zone-scoped in the controller; defining/changing/removing zones is Super Admin only.
router.route('/')
  .post(isSuperAdmin, createZone)
  .get(getZones);

router.route('/:id')
  .get(getZoneById)
  .put(isSuperAdmin, updateZone)
  .delete(isSuperAdmin, deleteZone);

module.exports = router;
