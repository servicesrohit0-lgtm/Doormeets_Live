const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');
const { adminAsBookingVendor } = require('../../middleware/adminBookingMiddleware');
const { bookingInScope } = require('../../middleware/recordScope');
const {
  getAllBookings,
  getManagementOverview,
  getBookingById,
  cancelBooking,
  getBookingAnalytics,
  assignVendor,
  broadcastToZone,
  rescheduleByAdmin,
  getRescheduleSlots,
  approveCancelBooking,
  rejectCancelBooking,
  updatePaintingWorkPlan
} = require('../../controllers/bookingControllers/adminBookingController');
const {
  getBookingById: getVendorBookingById,
  acceptBooking,
  rejectBooking,
  assignWorker,
  updateBookingStatus,
  addVendorNotes,
  startSelfJob,
  vendorReachedLocation,
  verifySelfVisit,
  completeSelfJob,
  collectSelfCash,
  collectAddonCash,
  payWorker,
  reconfirmBooking,
  cancelAcceptedBooking,
  requestCancelBooking,
  acceptReschedule,
  rejectReschedule,
  approveWorkerWork,
  rejectWorkerWork
} = require('../../controllers/bookingControllers/vendorBookingController');
const {
  createOrUpdateBill,
  getBillByBookingId
} = require('../../controllers/vendorControllers/vendorBillController');
const { getVendorWorkers } = require('../../controllers/vendorControllers/vendorWorkerController');
const {
  adminCreateSelfBookingForUser,
  adminCreateSelfBookingGroupForUser,
  lookupCustomerByPhone,
  listEligibleVendorsForBooking
} = require('../../controllers/bookingControllers/adminUserBookingController');
const { reviewVendorQrPayment } = require('../../controllers/bookingControllers/vendorQrPaymentController');
const { getSlotAvailability } = require('../../controllers/bookingControllers/userBookingController');
const VendorServiceCatalog = require('../../models/VendorServiceCatalog');
const VendorPartsCatalog = require('../../models/VendorPartsCatalog');
const { getRevisitEligibility, getRevisitSlots, createRevisit, assignRevisitVendor } = require('../../controllers/bookingControllers/revisitController');

const cancelBookingValidation = [
  body('cancellationReason').optional().trim()
];

const rejectBookingValidation = [
  body('reason').optional().trim()
];

const assignWorkerValidation = [
  body('workerId').custom((value) => {
    if (value === 'SELF') return true;
    if (mongoose.Types.ObjectId.isValid(value)) return true;
    throw new Error('Valid worker ID or "SELF" is required');
  })
];

const updateStatusValidation = [
  body('status').isIn(['pending', 'confirmed', 'assigned', 'visited', 'in_progress', 'work_done', 'work_done_submitted', 'completed', 'cancelled', 'rejected'])
    .withMessage('Invalid status')
];

const addNotesValidation = [
  body('notes').trim().notEmpty().withMessage('Notes are required')
];

const paintingWorkPlanValidation = [
  body('estimatedWorkDays').isInt({ min: 1, max: 365 }).withMessage('Work days must be between 1 and 365'),
  body('numberOfPainters').isInt({ min: 1, max: 100 }).withMessage('Number of painters must be between 1 and 100')
];

// Admin self-booking creation (userPhone-based, COD only)
const adminCreateSelfBookingValidation = [
  body('userName').trim().notEmpty().withMessage('User name is required').isLength({ min: 2, max: 60 }).withMessage('User name must be 2-60 characters'),
  body('userPhone').trim().notEmpty().withMessage('User phone is required'),
  body('serviceId').isMongoId().withMessage('Valid service ID is required'),
  body('vendorId').optional().custom((value) => {
    if (value && !/^[0-9a-fA-F]{24}$/.test(value)) {
      throw new Error('Valid vendor ID is required');
    }
    return true;
  }),
  body('address.addressLine1').trim().notEmpty().withMessage('Address line 1 is required'),
  body('address.city').trim().notEmpty().withMessage('City is required'),
  body('address.state').trim().notEmpty().withMessage('State is required'),
  body('address.pincode').trim().notEmpty().withMessage('Pincode is required'),
  body('bookingType').optional().isIn(['scheduled', 'instant']),
  body('scheduledDate').if((value, { req }) => req.body.bookingType !== 'instant').isISO8601().withMessage('Valid scheduled date is required'),
  body('scheduledTime').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Scheduled time is required'),
  body('timeSlot.start').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Time slot start is required'),
  body('timeSlot.end').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Time slot end is required')
];

// Multi-category admin checkout. Same rules as above minus the single top-level `serviceId` — a
// payload spanning several categories has no one service to name, so the group controller derives
// each booking's service from its own category bucket.
const adminCreateSelfBookingGroupValidation = [
  body('userName').trim().notEmpty().withMessage('User name is required').isLength({ min: 2, max: 60 }).withMessage('User name must be 2-60 characters'),
  body('userPhone').trim().notEmpty().withMessage('User phone is required'),
  body('bookedItems').isArray({ min: 1 }).withMessage('At least one booked item is required'),
  body('address.addressLine1').trim().notEmpty().withMessage('Address line 1 is required'),
  body('address.city').trim().notEmpty().withMessage('City is required'),
  body('address.state').trim().notEmpty().withMessage('State is required'),
  body('address.pincode').trim().notEmpty().withMessage('Pincode is required'),
  body('bookingType').optional().isIn(['scheduled', 'instant']),
  body('scheduledDate').if((value, { req }) => req.body.bookingType !== 'instant').isISO8601().withMessage('Valid scheduled date is required'),
  body('scheduledTime').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Scheduled time is required'),
  body('timeSlot.start').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Time slot start is required'),
  body('timeSlot.end').if((value, { req }) => req.body.bookingType !== 'instant').trim().notEmpty().withMessage('Time slot end is required')
];

const manage = [authenticate, isAdmin, bookingInScope, adminAsBookingVendor];

// ── Read-only admin booking views ──────────────────────────────────────────
router.get('/bookings', authenticate, isAdmin, getAllBookings);
router.get('/bookings/management/overview', authenticate, isAdmin, getManagementOverview);
router.get('/bookings/analytics', authenticate, isAdmin, getBookingAnalytics);
router.get('/bookings/lookup-customer', authenticate, isAdmin, lookupCustomerByPhone);
router.get('/bookings/eligible-vendors', authenticate, isAdmin, listEligibleVendorsForBooking);
router.get('/bookings/:id/revisit-eligibility', authenticate, isAdmin, bookingInScope, getRevisitEligibility);
router.get('/bookings/:id/revisit-slots', authenticate, isAdmin, bookingInScope, getRevisitSlots);
router.post('/bookings/:id/revisit', authenticate, isAdmin, bookingInScope, createRevisit);
router.post('/bookings/:id/revisit/assign', authenticate, isAdmin, bookingInScope, assignRevisitVendor);
router.put('/bookings/:id/painting-work-plan', authenticate, isAdmin, bookingInScope, paintingWorkPlanValidation, updatePaintingWorkPlan);
router.get('/bookings/:id', authenticate, isAdmin, bookingInScope, getBookingById);
router.post('/bookings/:id/vendor-qr-payment/review', authenticate, isAdmin, bookingInScope, reviewVendorQrPayment);
router.post('/bookings/:id/cancel', authenticate, isAdmin, bookingInScope, cancelBookingValidation, cancelBooking);
router.post('/bookings/:id/assign', authenticate, isAdmin, bookingInScope, assignVendor);
router.post('/bookings/:id/broadcast', authenticate, isAdmin, bookingInScope, broadcastToZone);
router.post('/bookings/:id/reschedule', authenticate, isAdmin, bookingInScope, rescheduleByAdmin);
router.get('/bookings/:id/reschedule-slots', authenticate, isAdmin, bookingInScope, getRescheduleSlots);
router.post('/bookings/:id/approve-cancel', authenticate, isAdmin, bookingInScope, approveCancelBooking);
router.post('/bookings/:id/reject-cancel', authenticate, isAdmin, bookingInScope, rejectCancelBooking);

router.post(
  '/bookings/slot-availability',
  authenticate,
  isAdmin,
  getSlotAvailability
);

// Create a COD self-booking for an arbitrary user (OTP bypass enabled for admin)
router.post(
  '/bookings/create-self',
  authenticate,
  isAdmin,
  adminCreateSelfBookingValidation,
  adminCreateSelfBookingForUser
);

// Same, but for a cart spanning several categories -> one booking per category, one payment.
router.post(
  '/bookings/create-self-group',
  authenticate,
  isAdmin,
  adminCreateSelfBookingGroupValidation,
  adminCreateSelfBookingGroupForUser
);

// ── Admin booking operations (vendor parity) ─────────────────────────────────
router.get('/bookings/catalog/services', authenticate, isAdmin, async (req, res) => {
  try {
    const services = await VendorServiceCatalog.find({ status: 'active' }).populate('categoryId', 'title').sort({ name: 1 });
    res.status(200).json({ success: true, services });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch services catalog' });
  }
});

router.get('/bookings/catalog/parts', authenticate, isAdmin, async (req, res) => {
  try {
    const parts = await VendorPartsCatalog.find({ status: 'active' }).populate('categoryId', 'title').sort({ name: 1 });
    res.status(200).json({ success: true, parts });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch parts catalog' });
  }
});

router.get('/bookings/:bookingId/bill', authenticate, isAdmin, getBillByBookingId);
router.post('/bookings/:bookingId/bill', authenticate, isAdmin, createOrUpdateBill);

router.get('/bookings/:id/manage', ...manage, getVendorBookingById);
router.get('/bookings/:id/vendor-workers', ...manage, getVendorWorkers);

router.post('/bookings/:id/accept', ...manage, acceptBooking);
router.post('/bookings/:id/reject', ...manage, rejectBookingValidation, rejectBooking);
router.post('/bookings/:id/cancel-accepted', ...manage, cancelAcceptedBooking);
router.post('/bookings/:id/request-cancel', ...manage, requestCancelBooking);
router.post('/bookings/:id/reschedule/accept', ...manage, acceptReschedule);
router.post('/bookings/:id/reschedule/reject', ...manage, rejectReschedule);
router.post('/bookings/:id/assign-worker', ...manage, assignWorkerValidation, assignWorker);
router.put('/bookings/:id/status', ...manage, updateStatusValidation, updateBookingStatus);
router.post('/bookings/:id/notes', ...manage, addNotesValidation, addVendorNotes);
router.put('/bookings/:id/reconfirm', ...manage, reconfirmBooking);

router.post('/bookings/:id/self/start', ...manage, startSelfJob);
router.post('/bookings/:id/self/reached', ...manage, vendorReachedLocation);
router.post('/bookings/:id/self/visit/verify', ...manage, verifySelfVisit);
router.post('/bookings/:id/self/complete', ...manage, completeSelfJob);
router.post('/bookings/:id/self/payment/collect', ...manage, collectSelfCash);
router.post('/bookings/:id/self/addon-payment/collect-cash', ...manage, collectAddonCash);
router.post('/bookings/:id/pay-worker', ...manage, payWorker);
router.post('/bookings/:id/approve-work', ...manage, approveWorkerWork);
router.post('/bookings/:id/reject-work', ...manage, rejectWorkerWork);

module.exports = router;
