const express = require('express');
const router = express.Router();
const {
  getAllShopOwners,
  getShopOwnerDetails,
  updateShopOwnerStatus,
  adjustShopOwnerWallet,
  createShopOwner
} = require('../../controllers/adminControllers/adminShopController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const { shopOwnerInScope } = require('../../middleware/recordScope');

// Protect all routes with admin check
router.use(authenticate, isAdmin);
// a zone admin opens / changes only shop owners of their own zones
router.use('/:id', (req, res, next) => shopOwnerInScope(req, res, next));

router.get('/', getAllShopOwners);
router.post('/', createShopOwner);
router.get('/:id', getShopOwnerDetails);
router.put('/:id/status', updateShopOwnerStatus);
router.post('/:id/wallet-adjust', adjustShopOwnerWallet);

module.exports = router;
