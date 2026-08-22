const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, hasPermission } = require('../../middleware/roleMiddleware');
const {
  getAllHelpCategories,
  createHelpCategory,
  updateHelpCategory,
  deleteHelpCategory
} = require('../../controllers/adminControllers/helpCategoryController');

router.use(authenticate, isAdmin, hasPermission('manage_support'));

router.get('/', getAllHelpCategories);
router.post('/', createHelpCategory);
router.put('/:id', updateHelpCategory);
router.delete('/:id', deleteHelpCategory);

module.exports = router;
