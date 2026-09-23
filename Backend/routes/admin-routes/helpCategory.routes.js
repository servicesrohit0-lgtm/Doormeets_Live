const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, hasPermission, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getAllHelpCategories,
  createHelpCategory,
  updateHelpCategory,
  deleteHelpCategory
} = require('../../controllers/adminControllers/helpCategoryController');

router.use(authenticate, isAdmin, hasPermission('manage_support'));

router.get('/', getAllHelpCategories);
router.post('/', canZoneEdit, createHelpCategory);
router.put('/:id', canZoneEdit, updateHelpCategory);
router.delete('/:id', canZoneDelete, deleteHelpCategory);

module.exports = router;
