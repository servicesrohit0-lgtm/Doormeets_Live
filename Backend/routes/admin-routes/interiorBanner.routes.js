const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
  getInteriorBanners,
  addInteriorBanner,
  updateInteriorBanner,
  deleteInteriorBanner
} = require('../../controllers/adminControllers/adminInteriorBannerController');

router.use(authenticate, isAdmin);

router.get('/', getInteriorBanners);
router.post('/', addInteriorBanner);
router.put('/:id', updateInteriorBanner);
router.delete('/:id', deleteInteriorBanner);

module.exports = router;
