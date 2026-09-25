const express = require('express');
const router = express.Router();
const { getImageBoxes, listImageBasedCategories, addImageBox, updateImageBox, deleteImageBox } = require('../../controllers/adminControllers/adminImageBoxController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');

router.use(authenticate);
router.use(isAdmin);

router.get('/categories', listImageBasedCategories);
router.route('/').get(getImageBoxes).post(addImageBox);
router.route('/:id').put(updateImageBox).delete(deleteImageBox);

module.exports = router;
