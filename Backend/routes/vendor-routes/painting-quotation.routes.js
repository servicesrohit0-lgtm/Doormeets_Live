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

// Photo of a wall, taken while measuring it (step 1). Returns the stored image URL.
const multer = require('multer');
const { createStorage } = require('../../middleware/uploadMiddleware');
const wallPhotoStorage = createStorage((req, file) => ({
  folder: 'painting_walls',
  public_id: `wall_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}));
const wallPhotoUpload = multer({
  storage: wallPhotoStorage,
  fileFilter: (req, file, cb) => (file.mimetype?.startsWith('image/') ? cb(null, true) : cb(new Error('Only images are allowed'))),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }
});
router.post('/wall-photo', (req, res) => wallPhotoUpload.single('photo')(req, res, (err) => {
  if (err) return res.status(400).json({ success: false, message: err.message || 'Upload failed' });
  const f = req.file;
  const url = f?.secure_url || f?.path || f?.location || null;
  if (!url) return res.status(400).json({ success: false, message: 'Choose a photo to upload.' });
  return res.json({ success: true, url });
}));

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
