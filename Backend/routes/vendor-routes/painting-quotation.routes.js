const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');

const {
  getQuotationByConsultationId,
  createQuotation,
  updateQuotation,
  submitQuotation,
  getProducts,
  getLabourRates,
  getSettingsForVendor,
  getBrandsForVendor,
  getTemplateForConsultation
} = require('../../controllers/vendorControllers/paintingQuotationController');

// All routes are restricted to authenticated vendors
router.use(authenticate, isVendor);

router.get('/quotations/:consultationId', getQuotationByConsultationId);
router.post('/quotations', createQuotation);
router.put('/quotations/:id', updateQuotation);
router.post('/quotations/:id/submit', submitQuotation);
router.get('/brands', getBrandsForVendor);
router.get('/products', getProducts);
router.get('/labour-rates', getLabourRates);
router.get('/template/:consultationId', getTemplateForConsultation);
router.get('/settings', getSettingsForVendor);
router.get('/colors', require('../../controllers/vendorControllers/paintingQuotationController').getColors);
router.get('/extras', require('../../controllers/vendorControllers/paintingQuotationController').getExtras);
router.get('/opening-paints', require('../../controllers/vendorControllers/paintingQuotationController').getOpeningPaints);

module.exports = router;
