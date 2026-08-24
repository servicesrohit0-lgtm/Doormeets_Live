const express = require('express');
const router = express.Router();
const { getPublicHelpCategories } = require('../../controllers/adminControllers/helpCategoryController');

router.get('/', getPublicHelpCategories);

module.exports = router;
