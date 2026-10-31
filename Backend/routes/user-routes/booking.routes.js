const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../middleware/authMiddleware');
const { isUser } = require('../../middleware/roleMiddleware');
const { blockIfOnlinePaymentDisabled } = require('../../utils/onlinePaymentGuard');
const {
  createBooking,
  getUserBookings,
  getBookingById,
  cancelBooking,
  rescheduleBooking,
  addReview,
  getUserRatings,
  getPastServices,
  getSlotAvailability
} = require('../../controllers/bookingControllers/userBookingController');
const { createBookingGroup } = require('../../controllers/bookingControllers/bookingGroupController');
const { getRevisitEligibility, getRevisitSlots, createRevisit } = require('../../controllers/bookingControllers/revisitController');

// Validation rules
const createBookingValidation = [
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
  body('scheduledDate').isISO8601().withMessage('Valid scheduled date is required'),
  body('scheduledTime').trim().notEmpty().withMessage('Scheduled time is required'),
  body('timeSlot.start').trim().notEmpty().withMessage('Time slot start is required'),
  body('timeSlot.end').trim().notEmpty().withMessage('Time slot end is required')
];

// Multi-category checkout. Same shape as createBookingValidation minus `serviceId`: the group
// controller derives each booking's service from its own category bucket, so the client doesn't
// send one top-level serviceId for a payload that spans several services.
const createBookingGroupValidation = [
  body('bookedItems').isArray({ min: 1 }).withMessage('At least one booked item is required'),
  body('address.addressLine1').trim().notEmpty().withMessage('Address line 1 is required'),
  body('address.city').trim().notEmpty().withMessage('City is required'),
  body('address.state').trim().notEmpty().withMessage('State is required'),
  body('address.pincode').trim().notEmpty().withMessage('Pincode is required'),
  body('scheduledDate').isISO8601().withMessage('Valid scheduled date is required'),
  body('scheduledTime').trim().notEmpty().withMessage('Scheduled time is required'),
  body('timeSlot.start').trim().notEmpty().withMessage('Time slot start is required'),
  body('timeSlot.end').trim().notEmpty().withMessage('Time slot end is required')
];

const cancelBookingValidation = [
  body('cancellationReason').optional().trim()
];

const rescheduleBookingValidation = [
  body('scheduledDate').isISO8601().withMessage('Valid scheduled date is required'),
  body('scheduledTime').trim().notEmpty().withMessage('Scheduled time is required'),
  body('timeSlot.start').trim().notEmpty().withMessage('Time slot start is required'),
  body('timeSlot.end').trim().notEmpty().withMessage('Time slot end is required')
];

const addReviewValidation = [
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5'),
  body('review').optional().trim(),
  body('reviewImages').optional().isArray().withMessage('Review images must be an array')
];

// Routes
router.get('/ratings', authenticate, isUser, getUserRatings);
router.get('/past-services', authenticate, isUser, getPastServices);
// Which slots on a given date still have a free professional (checkout slot picker).
router.post('/slot-availability', authenticate, isUser, getSlotAvailability);
router.post('/', authenticate, isUser, createBookingValidation, createBooking);
// One checkout spanning several categories -> one booking per category, sharing a bookingGroupId.
router.post('/group', authenticate, isUser, createBookingGroupValidation, createBookingGroup);
router.get('/', authenticate, isUser, getUserBookings);
router.get('/:id/revisit-eligibility', authenticate, isUser, getRevisitEligibility);
router.get('/:id/revisit-slots', authenticate, isUser, getRevisitSlots);
router.post('/:id/revisit', authenticate, isUser, createRevisit);
router.get('/:id', authenticate, isUser, getBookingById);
router.post('/:id/cancel', authenticate, isUser, cancelBookingValidation, cancelBooking);
// IMAGE_CONSULTANT: order exactly the products the consultant confirmed after the visit.
// Only the online option is blocked for flagged accounts; cash still works.
const blockOnlineChoice = (req, res, next) => (req.body && req.body.paymentMethod === 'online' ? blockIfOnlinePaymentDisabled(req, res, next) : next());
router.post('/:id/order-recommended-products', authenticate, isUser, blockOnlineChoice, require('../../controllers/bookingControllers/consultantProductFlowController').orderRecommendedProducts);
router.post('/:id/order-recommended-products/verify', authenticate, isUser, require('../../controllers/bookingControllers/consultantProductFlowController').verifyRecommendedProductsPayment);
router.put('/:id/reschedule', authenticate, isUser, rescheduleBookingValidation, rescheduleBooking);
router.post('/:id/review', authenticate, isUser, addReviewValidation, addReview);

module.exports = router;


