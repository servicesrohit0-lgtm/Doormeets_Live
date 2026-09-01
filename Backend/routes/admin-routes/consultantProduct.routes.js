const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  updateProductStatus,
  reorderProducts,
  deleteProduct
} = require('../../controllers/adminControllers/consultantProductController');

router.use(authenticate, isAdmin);

router.route('/consultant-products')
  .get(getProducts)
  .post(createProduct);

router.route('/consultant-products/reorder')
  .put(reorderProducts);

router.route('/consultant-products/:id')
  .get(getProductById)
  .put(updateProduct)
  .delete(deleteProduct);

router.route('/consultant-products/:id/status')
  .patch(updateProductStatus);

module.exports = router;
