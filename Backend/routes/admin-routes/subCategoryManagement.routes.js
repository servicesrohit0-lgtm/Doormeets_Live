const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const subCategoryController = require('../../controllers/adminControllers/subCategoryController');
const { body } = require('express-validator');

const createValidation = [
  body('categoryId').notEmpty().withMessage('Category ID is required'),
  body('title').notEmpty().withMessage('Title is required')
];

router.use(authenticate, isAdmin);

router.post('/', canZoneEdit, createValidation, subCategoryController.createSubCategory);
router.get('/', subCategoryController.getAllSubCategories);
// Must come before the '/:id' routes below — otherwise Express would try to treat
// 'reorder' as an :id value on GET/PUT '/:id'.
router.put('/reorder', canZoneEdit, subCategoryController.reorderSubCategories);
router.get('/:id', subCategoryController.getSubCategoryById);
router.put('/:id', canZoneEdit, createValidation, subCategoryController.updateSubCategory);
router.delete('/:id', canZoneDelete, subCategoryController.deleteSubCategory);

module.exports = router;
