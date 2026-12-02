const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const {
  getBrands,
  getBrandById,
  createBrand,
  updateBrand,
  updateBrandStatus,
  updateTierCoverage,
  reorderBrands,
  deleteBrand,
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  updateProductStatus,
  updateProductFeature,
  updateProductRecommend,
  updateProductVendorVisibility,
  reorderProducts,
  deleteProduct,
  getLabourRates,
  createLabourRate,
  updateLabourRate,
  deleteLabourRate,
  getConsultationOverview,
  getRateCard,
  updateRateCard
} = require('../../controllers/adminControllers/paintingController');

const {
  getQuotations,
  getQuotationById,
  updateQuotation,
  startReview,
  approveQuotation,
  rejectQuotation,
  requestRevision,
  getQuotationHistory,
  deleteQuotation
} = require('../../controllers/adminControllers/paintingAdminController');

// All routes are protected and for admin only
router.use(authenticate, isAdmin);

// Painting Consultations Overview
router.route('/painting/consultation-overview').get(getConsultationOverview);

// Painting survey (consultation) service — the fee lives on its Price Matrix rows
router.get('/painting/consultation-service', require('../../controllers/publicControllers/paintingSurveyController').getConsultationServiceForAdmin);

// "Get an estimate" setup of a painting service (option groups, zone-wise approximate prices, survey rooms)
const paintingEstimateCtl = require('../../controllers/adminControllers/paintingEstimateController');
router.get('/painting/estimate/:serviceId', paintingEstimateCtl.getEstimate);
router.put('/painting/estimate/:serviceId', paintingEstimateCtl.saveEstimate);
router.post('/painting/estimate/:serviceId/copy-from/:fromServiceId', paintingEstimateCtl.copyEstimate);

// Rate card (GST, delivery, waterproofing)
router.route('/painting/rate-card')
  .get(getRateCard)
  .put(updateRateCard);

// Admin > Settings > Painting Settings: advance % and the vendor's % of the labour
const payoutRules = require('../../controllers/adminControllers/paintingPayoutRulesController');
router.route('/painting/payout-rules').get(payoutRules.getPayoutRules).put(payoutRules.savePayoutRules);

// Application methods (Roller / Spray ...) and exterior paints
const paintCatalog = require('../../controllers/adminControllers/paintingCatalogController');
router.route('/painting/application-methods')
  .get(paintCatalog.getApplicationMethods)
  .post(paintCatalog.createApplicationMethod);
router.route('/painting/application-methods/:id')
  .put(paintCatalog.updateApplicationMethod)
  .delete(paintCatalog.deleteApplicationMethod);

router.route('/painting/exterior-paints')
  .get(paintCatalog.getExteriorPaints)
  .post(paintCatalog.createExteriorPaint);
router.route('/painting/exterior-paints/:id')
  .put(paintCatalog.updateExteriorPaint)
  .delete(paintCatalog.deleteExteriorPaint);

// Paint colours (per brand): name, code, swatch / image, extra ₹/sq ft
const paintColors = require('../../controllers/adminControllers/paintingColorController');
router.route('/painting/colors').get(paintColors.getColors).post(paintColors.createColor);
router.route('/painting/colors/:id').put(paintColors.updateColor).delete(paintColors.deleteColor);

// Paint Brands
router.route('/painting/brands')
  .get(getBrands)
  .post(createBrand);

router.route('/painting/brands/reorder')
  .put(reorderBrands);

router.route('/painting/brands/:id')
  .get(getBrandById)
  .put(updateBrand)
  .delete(deleteBrand);

router.put('/painting/brands/:id/tiers/:tierId/coverage', updateTierCoverage);
router.route('/painting/brands/:id/status')
  .patch(updateBrandStatus);

// Paint Products
router.route('/painting/products')
  .get(getProducts)
  .post(createProduct);

router.route('/painting/products/reorder')
  .put(reorderProducts);

router.route('/painting/products/:id')
  .get(getProductById)
  .put(updateProduct)
  .delete(deleteProduct);

router.route('/painting/products/:id/status')
  .patch(updateProductStatus);

router.route('/painting/products/:id/feature')
  .patch(updateProductFeature);

router.route('/painting/products/:id/recommend')
  .patch(updateProductRecommend);

router.route('/painting/products/:id/vendor-visibility')
  .patch(updateProductVendorVisibility);

// Labour Rates
router.route('/painting/labour-rates')
  .get(getLabourRates)
  .post(createLabourRate);

router.route('/painting/labour-rates/:id')
  .put(updateLabourRate)
  .delete(deleteLabourRate);

// Painting Quotations
// Painting work after the customer accepted (advance, assign / broadcast, schedule, progress)
const paintingJobs = require('../../controllers/paintingJobController');
router.get('/painting/jobs', paintingJobs.adminList);
router.get('/painting/jobs/for-booking/:bookingId', paintingJobs.adminForBooking);
router.get('/painting/jobs/:id', paintingJobs.adminGet);
router.get('/painting/jobs/:id/vendors', paintingJobs.adminEligibleVendors);
router.put('/painting/jobs/:id/advance', paintingJobs.adminSetAdvance);
router.post('/painting/jobs/:id/payments/:kind/mark-paid', paintingJobs.adminMarkPaid);
router.post('/painting/jobs/:id/dispatch', paintingJobs.adminDispatch);
router.post('/painting/jobs/:id/withdraw', paintingJobs.adminWithdraw);
router.put('/painting/jobs/:id/schedule', paintingJobs.adminReschedule);
// GPS check: the site location of a survey, and accepting work reports sent from elsewhere
const paintingSite = require('../../controllers/adminControllers/paintingSiteController');
router.route('/painting/site/:consultationId').get(paintingSite.getSite).put(paintingSite.saveSite);
router.post('/painting/jobs/:id/location-ok', paintingSite.approveReports);

router.route('/painting/quotations')
  .get(getQuotations);

router.route('/painting/quotations/:id')
  .get(getQuotationById)
  .put(updateQuotation)
  .delete(deleteQuotation);

router.route('/painting/quotations/:id/start-review')
  .post(startReview);

router.route('/painting/quotations/:id/approve')
  .post(approveQuotation);

router.route('/painting/quotations/:id/reject')
  .post(rejectQuotation);

router.route('/painting/quotations/:id/request-revision')
  .post(requestRevision);

router.route('/painting/quotations/:id/history')
  .get(getQuotationHistory);

module.exports = router;
