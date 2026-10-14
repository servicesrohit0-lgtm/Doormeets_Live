const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const c = require('../../controllers/adminControllers/interiorCatalogController');

// Interior catalog: Master Product -> Product -> Element (mounted at /api/admin/interior-catalog)
router.use(authenticate, isAdmin);

router.route('/page-design').get(c.getPageDesign).put(c.savePageDesign);

router.route('/settings').get(c.getSettings).put(c.saveSettings);

router.route('/master-products').get(c.getMasterProducts).post(c.createMasterProduct);
router.route('/master-products/:id').put(c.updateMasterProduct).delete(c.deleteMasterProduct);
router.put('/master-products/:id/products', c.setMasterProductProducts);

router.route('/products').get(c.getProducts).post(c.createProduct);
router.route('/product-filters').get(c.getProductFilters).post(c.createProductFilter);
router.route('/product-filters/:id').delete(c.deleteProductFilter);
router.put('/product-filters/:id/products', c.setProductFilterProducts);
router.route('/products/:id').get(c.getProduct).put(c.updateProduct).delete(c.deleteProduct);
router.put('/products/:id/elements', c.setProductElements);

router.route('/elements').get(c.getElements).post(c.createElement);
router.route('/elements/:id').put(c.updateElement).delete(c.deleteElement);

module.exports = router;
