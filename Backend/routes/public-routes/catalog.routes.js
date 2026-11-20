const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isUser } = require('../../middleware/roleMiddleware');
const {
  getPublicCategories,
  getPublicSubCategories,
  getPublicBrands,
  getPublicBrandBySlug,
  getPublicServices,
  getPublicHomeContent,
  getPublicHomeData,
  getPublicBookingHierarchy,
  getPublicProfessions,
  getPublicTrainingData,
  registerInterest,
  getPublicServiceDynamicDetails,
  resolveZoneByCoordinates,
  getZonePaymentOptions,
  getPublicConsultantProducts,
  getPublicConsultantPage,
  getPublicInteriorStorefront
} = require('../../controllers/publicControllers/catalogController');

// Public routes - no authentication required
router.get('/training-data', getPublicTrainingData);
router.get('/categories', getPublicCategories);
router.get('/subcategories', getPublicSubCategories);
router.get('/brands', getPublicBrands); // Formerly services
router.get('/brands/slug/:slug', getPublicBrandBySlug);
router.get('/services', getPublicServices); // New services
router.get('/services/:id/dynamic-details', getPublicServiceDynamicDetails);
router.get('/home-content', getPublicHomeContent);
router.get('/home-data', getPublicHomeData);
router.get('/booking-hierarchy', getPublicBookingHierarchy);
router.get('/professions', getPublicProfessions);
router.get('/zones/resolve', resolveZoneByCoordinates);
// SEO: page meta for crawlers / previews, the list of indexable pages, and the sitemap
const seo = require('../../controllers/publicControllers/seoController');
router.get('/seo/meta', seo.getSeoMeta);
router.get('/seo/pages', seo.getSeoPages);
router.get('/sitemap.xml', seo.getSitemapXml);
router.get('/zones/payment-options', getZonePaymentOptions);
router.get('/consultant-products', getPublicConsultantProducts);
router.get('/consultant-page', getPublicConsultantPage);
router.get('/painting/survey-target', require('../../controllers/publicControllers/paintingSurveyController').getPaintingSurveyTarget);
router.get('/painting/estimate/:serviceId', require('../../controllers/publicControllers/paintingSurveyController').getPublicEstimate);
router.get('/interior-storefront', getPublicInteriorStorefront);

// Interior catalog: Master Product -> Product -> Element
const interiorCatalog = require('../../controllers/publicControllers/interiorCatalogPublicController');
router.get('/interior/master-products', interiorCatalog.listMasterProducts);
router.get('/interior/master-products/:slug', interiorCatalog.getMasterProduct);
router.get('/interior/products/:id', interiorCatalog.getProduct);
router.get('/interior/elements/:id', interiorCatalog.getElement);

// Authenticated user category interest registration
router.post('/categories/:categoryId/interested', authenticate, isUser, registerInterest);

module.exports = router;
