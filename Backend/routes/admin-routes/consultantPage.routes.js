const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
  getPage,
  savePage,
  saveItemPrice,
  deleteItemPrice,
  assignConsultant,
  searchConsultantVendors
} = require('../../controllers/adminControllers/consultantPageController');

router.use(authenticate, isAdmin);

router.route('/consultant-pages/:categoryId')
  .get(getPage)
  .put(savePage);

router.put('/consultant-pages/:categoryId/consultant', assignConsultant);

router.route('/consultant-pricing/:categoryId/item')
  .put(saveItemPrice)
  .delete(deleteItemPrice);

router.get('/consultant-vendors', searchConsultantVendors);

module.exports = router;
