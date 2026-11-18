const express = require('express');
const router = express.Router();
const multer = require('multer');
const { createStorage } = require('../../middleware/uploadMiddleware');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const ctl = require('../../controllers/paintingJobController');

// Painting work (after the customer accepted the quote): offers, painters, daily work reports, completion.
const storage = createStorage((req, file) => ({
  folder: `painting_jobs/${req.params.id || 'general'}`,
  public_id: `${file.fieldname}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}));
const imageOnly = (req, file, cb) => (file.mimetype?.startsWith('image/') ? cb(null, true) : cb(new Error('Only images are allowed')));
const upload = multer({ storage, fileFilter: imageOnly, limits: { fileSize: 10 * 1024 * 1024, files: 10 } });
const withUpload = (mw) => (req, res, next) => mw(req, res, (err) => (err ? res.status(400).json({ success: false, message: err.message || 'Upload failed' }) : next()));

router.use(authenticate, isVendor);
router.get('/', ctl.vendorList);
router.get('/:id', ctl.vendorGet);
router.post('/:id/accept', ctl.vendorAccept);
router.post('/:id/decline', ctl.vendorDecline);
router.post('/:id/painters', withUpload(upload.single('aadhaarPhoto')), ctl.vendorAddPainter);
router.delete('/:id/painters/:painterId', ctl.vendorRemovePainter);
router.post('/:id/visits/:visitId/report', withUpload(upload.array('photos', 10)), ctl.vendorReport);
router.post('/:id/complete/request', ctl.vendorRequestCompletion);
router.post('/:id/complete/verify', ctl.vendorVerifyCompletion);
router.post('/:id/balance/cash', ctl.vendorCollectCash);

module.exports = router;
