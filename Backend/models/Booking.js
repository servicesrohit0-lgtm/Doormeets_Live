const mongoose = require('mongoose');
const { BOOKING_STATUS, PAYMENT_STATUS } = require('../utils/constants');

/**
 * Booking Model
 * Represents service bookings made by users
 * Organized by logical sections for better maintainability
 */
const bookingSchema = new mongoose.Schema({
  // ==========================================
  // 1. IDENTIFIERS
  // ==========================================
  bookingNumber: {
    type: String,
    unique: true,
    required: true
  },
  // Kept alongside the now-equally-short bookingNumber for backward compatibility — older
  // bookings saved before bookingNumber itself became short still have a readable reference
  // here. sparse+unique so it's optional on any booking created before this field existed.
  shortReference: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User is required'],
    index: true
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: false,
    index: true
  },
  workerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Worker',
    default: null,
    index: true
  },
  notifiedVendors: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor'
  }],
  subCategoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SubCategory',
    default: null
  },

  // ==========================================
  // WAVE-BASED ALERTING
  // ==========================================
  potentialVendors: [{
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
    distance: { type: Number }, // in km
    wave: { type: Number } // wave assignment level
  }],
  currentWave: {
    type: Number,
    default: 1
  },
  waveStartedAt: {
    type: Date,
    default: null
  },
  // Admin zone broadcast: set when an admin pushes a pending_admin booking to EVERY eligible
  // vendor in its zone. While set, the scheduler's search deadline is `expiresAt` (a longer
  // window than the normal 60s auto-dispatch) instead of createdAt + wave duration.
  adminBroadcastAt: {
    type: Date,
    default: null
  },
  adminBroadcastCount: {
    type: Number,
    default: 0
  },
  expiresAt: {
    type: Date,
    default: null
  },
  isBidding: {
    type: Boolean,
    default: false
  },
  biddingDeadline: {
    type: Date,
    default: null
  },

  // ==========================================
  // 2. SERVICE INFORMATION
  // ==========================================
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: [true, 'Service is required'],
    index: true
  },
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: false,
    index: true
  },
  serviceName: {
    type: String,
    required: true
  },
  serviceCategory: {
    type: String,
    required: [true, 'Service category is required']
  },
  // A multi-category booking (e.g. an Inverter Installation + a Plumbing Consultant added to the
  // same cart before checkout) still only ever gets ONE serviceCategory above — it's the
  // dispatch/vendor-zone-matching field (see bookingSchema.index below and vendorMatchService),
  // so its single-category meaning can't be changed without touching matching. This is a
  // display-only list of every distinct category actually present in bookedItems, so Partner
  // App "Service Type" and the customer app's category heading can show all of them instead of
  // just the first one. Absent/empty on older bookings created before this field existed.
  allServiceCategories: { type: [String], default: undefined },
  // Visual Identity (For easier UI access)
  categoryIcon: { type: String, default: null }, // URL to category icon
  brandName: { type: String, default: null },    // e.g. "LG", "Samsung"
  brandIcon: { type: String, default: null },    // URL to brand logo
  description: {
    type: String,
    trim: true
  },
  serviceImages: [{
    type: String
  }],
  serviceType: {
    type: String,
    enum: ['service', 'product'],
    default: 'service'
  },
  isConsultation: {
    type: Boolean,
    default: false
  },
  consultationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PaintingConsultation',
    default: null
  },
  // Filled by admin after a painting booking is completed. Kept on the booking (instead of
  // relying on quotation defaults) so the customer only sees values explicitly confirmed by
  // the admin for this particular job.
  paintingWorkPlan: {
    estimatedWorkDays: { type: Number, min: 1, default: null },
    numberOfPainters: { type: Number, min: 1, default: null },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null }
  },
  // IMAGE_CONSULTANT bookings only (service.serviceType === 'image_base'): the ConsultantProduct
  // catalog entries the customer picked while browsing, and photos the customer uploaded of their
  // own space/item — both purely informational for the vendor doing the consultation, not billed
  // line items. Snapshotting name/price alongside the id (like bookedItems below) so this still
  // renders correctly if the product is later edited or deleted from the catalog.
  // IMAGE_CONSULTANT flow, step 2: after the consultation visit the consultant confirms which catalog
  // products suit the customer's home. Prices are snapshotted from the catalog (zone price) at that
  // moment. The customer can then order exactly this list; `order` tracks that order. See
  // controllers/bookingControllers/consultantProductFlowController.js.
  consultantRecommendation: {
    // '' = the older flow (customer confirms and pays the items). 'final_bill' = the consultant
    // billed catalog elements (Master Product -> Product -> Element) and just marks Work Done; the
    // bill is shown to the customer and admin, nobody tracks an order. See consultantProductFlowController.
    mode: { type: String, enum: ['', 'final_bill'], default: '' },
    items: [{
      productId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConsultantProduct' }, // the element
      // final_bill lines: where the element was picked from
      masterProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'InteriorMasterProduct', default: null },
      masterTitle: { type: String, default: '' },
      interiorProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'InteriorProduct', default: null },
      productTitle: { type: String, default: '' },
      priceUnit: { type: String, default: '' },
      isSet: { type: Boolean, default: false },
      name: { type: String },
      image: { type: String, default: '' },
      price: { type: Number, default: 0 },
      quantity: { type: Number, default: 1, min: 1 }
    }],
    itemsTotal: { type: Number, default: 0 },
    note: { type: String, default: '' },
    submittedAt: { type: Date, default: null },
    order: {
      status: {
        type: String,
        enum: ['none', 'billed', 'awaiting_customer', 'awaiting_payment', 'cash_pending', 'paid', 'cash_collected', 'declined', 'cancelled', 'placed', 'confirmed', 'delivered'],
        default: 'none'
      },
      placedAt: { type: Date, default: null },
      confirmedAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null },
      cancelledAt: { type: Date, default: null },
      declinedAt: { type: Date, default: null },
      cashCollectedAt: { type: Date, default: null },
      // Collected in cash by the consultant on delivery — not routed through the platform wallet.
      paymentMethod: { type: String, enum: ['', 'cash', 'online'], default: '' },
      paymentStatus: { type: String, enum: ['pending', 'paid', 'cash_pending', 'cash_collected', 'not_applicable'], default: 'pending' },
      total: { type: Number, default: 0 },
      razorpayOrderId: { type: String, default: null },
      razorpayPaymentId: { type: String, default: null }
    }
  },
  selectedConsultantProducts: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConsultantProduct' },
    name: { type: String, default: '' },
    price: { type: Number, default: 0 },
    image: { type: String, default: '' },
    quantity: { type: Number, default: 1, min: 1, max: 99 },
    // true = the customer picked the category's complete set (ConsultantPage.setPrice); no productId
    isSet: { type: Boolean, default: false }
  }],
  customerUploadedImages: [{
    type: String
  }],
  // Every distinct SubCategory across bookedItems. A booking is dispatched only to vendors who
  // are assigned ALL of these — a customer who put four Electrician sub-services in one card
  // must get a vendor who does all four, not one who happens to cover the first line item.
  // Resolved server-side from each line's Service, never trusted from the client.
  requiredSubCategoryIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SubCategory',
    index: true
  }],

  // Booked Items (Brand > Card snapshot)
  bookedItems: [{
    brandName: { type: String, default: '' },
    brandIcon: { type: String, default: null },
    serviceName: { type: String, default: '' },
    // The Service this line came from, and the SubCategory that Service belongs to. Recorded per
    // line so vendor eligibility can be re-derived for this booking at any point (admin reassign,
    // re-broadcast) without re-reading the whole catalog.
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    subCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubCategory',
      default: null
    },
    // Which Service.variants[] entries this line includes, and how many of each. Recorded so
    // vendor payout can look up the right PricingConfig rows: a variant-based service
    // (MULTI_VISIT) has one pricing row per variant per zone, and matching on card.title alone
    // is not reliable. Quantity is per-variant because the detail page lets a customer take
    // e.g. 2× one add-on and 1× another on the same line.
    selectedVariants: [{
      variantId: { type: mongoose.Schema.Types.ObjectId },
      title: { type: String, default: '' },
      quantity: { type: Number, default: 1 }
    }],
    card: {
      title: { type: String },
      subtitle: { type: String },
      price: { type: Number, default: 0 },
      originalPrice: { type: Number },
      duration: { type: String },
      description: { type: String },
      imageUrl: { type: String },
      features: [{ type: String }]
    },
    quantity: { type: Number, default: 1 }
  }],

  // ==========================================
  // 3. PRICING & BILLING
  // ==========================================
  basePrice: {
    type: Number,
    required: [true, 'Base price is required'],
    min: 0
  },
  discount: {
    type: Number,
    default: 0,
    min: 0
  },
  tax: {
    type: Number,
    default: 0,
    min: 0
  },
  visitingCharges: {
    type: Number,
    default: 0,
    min: 0
  },
  instantMarkupCharged: {
    type: Number,
    default: 0
  },
  // Category-wise minimum-cart enforcement (Category.minCartAmount / minCartServiceCharge).
  // When the cart was below the category's minimum, the item itself was billed at that minimum
  // (no separate "top-up" line) and minCartServiceCharge — a flat fee — was added on top.
  // minCartApplied is false, and minCartServiceCharge 0, when the cart already met the minimum
  // or the category has no minimum set.
  minCartApplied: {
    type: Boolean,
    default: false
  },
  minCartServiceCharge: {
    type: Number,
    default: 0
  },
  // Snapshot of Category.minCartServiceChargeAdminShare/VendorShare at the moment this booking
  // was created — never re-read from Category later, so an admin editing the split afterward
  // can't retroactively change an already-placed booking's payout. Tax on each share is computed
  // at completion time (minCartPricing.calculateServiceChargeSplit, called from completeSelfJob /
  // commissionService.processBookingCompletion) since the vendor's tax type isn't known until a
  // vendor has actually accepted the job.
  minCartServiceChargeAdminShare: {
    type: Number,
    default: 0
  },
  minCartServiceChargeVendorShare: {
    type: Number,
    default: 0
  },
  // Set when a vendor-added, same-category add-on (via createOrUpdateBill) brought the cart's
  // combined total up to Category.minCartAmount after all — the charge above only ever existed to
  // top up a too-small cart, and this one isn't too small any more, so it's waived (minCartApplied
  // flips back to false, minCartServiceCharge to 0) rather than silently kept. Snapshotted here
  // purely for the admin/customer to see what happened and how much, since the two live fields
  // above no longer carry that history once zeroed.
  minCartWaived: {
    type: Boolean,
    default: false
  },
  minCartWaivedAmount: {
    type: Number,
    default: 0
  },
  minCartWaivedAt: {
    type: Date,
    default: null
  },
  // Set when several bookings were created together from one multi-category checkout: they share
  // this id so a single payment can cover all of them, while each stays a fully independent
  // booking (own vendor, own status, own cancellation/refund). null for every single-category
  // booking, so all pre-existing queries and flows are untouched.
  bookingGroupId: {
    type: String,
    default: null,
    index: true
  },
  bookingKind: {
    type: String,
    enum: ['standard', 'revisit'],
    default: 'standard',
    index: true
  },
  revisit: {
    originalBookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true },
    originalBookedItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    originalVendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    requestedBy: { type: String, enum: ['user', 'admin', null], default: null },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    photos: [{ type: String }],
    windowDays: { type: Number, default: null },
    expiresAt: { type: Date, default: null, index: true },
    maxRevisits: { type: Number, default: 1 },
    isAlternateVendor: { type: Boolean, default: false },
    vendorResponseRequired: { type: Boolean, default: true },
    vendorPayout: { type: Number, default: 0, min: 0 },
    payoutOverridden: { type: Boolean, default: false },
    payoutStatus: { type: String, enum: ['not_applicable', 'unpaid', 'processing', 'paid'], default: 'not_applicable' },
    payoutPaidAt: { type: Date, default: null }
  },
  // Admin-imposed penalty (User.wallet.penalty) carried by THIS booking. `penalty` is the GST-
  // inclusive amount the customer pays on top of the service; penaltyNet/penaltyGst are its
  // pre-tax and GST parts (net = penalty * 100 / (100 + gst%)). All of it is platform revenue —
  // see services/commissionService.js. Kept apart from finalAmount's service components.
  penalty: {
    type: Number,
    default: 0,
    min: 0
  },
  penaltyNet: { type: Number, default: 0, min: 0 },
  penaltyGst: { type: Number, default: 0, min: 0 },
  // Guards giving the penalty back to the customer when this booking is cancelled unpaid.
  penaltyRestored: { type: Boolean, default: false },
  extraCharges: [{
    name: { type: String, required: true },
    quantity: { type: Number, default: 1 },
    price: { type: Number, required: true },
    total: { type: Number, required: true }
  }],
  extraChargesTotal: {
    type: Number,
    default: 0
  },
  // Total Value of the Booking (set after bill generation)
  finalAmount: {
    type: Number,
    required: [true, 'Final amount is required'],
    min: 0
  },
  // Amount specifically payable by the user (might differ from finalAmount in plan cases)
  userPayableAmount: {
    type: Number,
    default: 0
  },

  // ==========================================
  // 3b. PROMO CODE (kept fully separate from the generic `discount` field above — a promo
  // discount must never mix with plan-benefit/service-markdown discounts, so it can be tracked,
  // audited, and — critically — excluded from vendor payout / GST math independently of them.)
  // ==========================================
  promoCodeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PromoCode',
    default: null
  },
  promoCode: {
    type: String,
    default: null
  },
  promoDiscountAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  // Unlike voucher/loyalty (100% platform-funded), a promo code's discount is split 50/50
  // between admin's margin and the vendor's payout — see utils/promoValidator.js
  // (validateAndCalculatePromo) for how these are computed and capped, and
  // services/commissionService.js#processBookingCompletion for where promoVendorShare is
  // actually deducted from the vendor's settled earning. Snapshotted here at booking-creation
  // time so settlement never has to re-derive the split later.
  promoAdminShare: {
    type: Number,
    default: 0,
    min: 0
  },
  promoVendorShare: {
    type: Number,
    default: 0,
    min: 0
  },
  promoApplied: {
    type: Boolean,
    default: false
  },

  // 3c. GIFT VOUCHER — same treatment as the promo block above, and for the same reasons.
  // A voucher discount used to be folded into the generic `discount` field by the client,
  // which made it (a) untrackable, (b) indistinguishable from a plan benefit, and (c) invisible
  // to the vendor-payout protection that promo discounts already had.
  voucherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Voucher',
    default: null
  },
  voucherCode: {
    type: String,
    default: null
  },
  voucherDiscountAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  voucherApplied: {
    type: Boolean,
    default: false
  },

  // What the customer would have paid with every platform-funded discount removed but each
  // other existing discount kept as-is
  // (= finalAmount + promoDiscountAmount + voucherDiscountAmount + loyaltyDiscountAmount).
  // Equals finalAmount when none were applied, so it stays correct for old bookings too.
  originalAmount: {
    type: Number,
    default: 0
  },
  // Completion-time snapshot of adminMarginNet, kept as its own field solely so promo-aware
  // surfaces (Analytics/Reports/Admin Booking Details) have one unambiguous name to show as
  // "Platform Commission" without touching what adminMarginNet means anywhere else in the app.
  platformCommission: {
    type: Number,
    default: 0
  },
  // The platform's true bottom-line profit on this booking: platformCommission minus whatever
  // promo discount was given away. Promo Discount = Platform Marketing Expense — this is the
  // ONLY figure it ever reduces. Never vendor earnings, never GST.
  platformProfit: {
    type: Number,
    default: 0
  },

  // Reference to VendorBill (single source of truth for earnings/commission)
  vendorBillId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'VendorBill',
    default: null
  },
  totalAmount: {
    type: Number,
    default: 0
  },
  adminCommission: {
    type: Number,
    default: 0
  },
  // Admin's raw margin (customerPrice - vendorPayoutBase) BEFORE the platform's own GST
  // liability on that margin is deducted. This is distinct from adminCommission, which also
  // folds in the SGST/CGST/commission siphoned from the vendor's side.
  adminMarginGross: {
    type: Number,
    default: 0
  },
  // GST the platform owes on its own margin (adminMarginGross * gstPercentage).
  adminMarginGst: {
    type: Number,
    default: 0
  },
  // What's actually left of the platform's margin after remitting its own GST — the figure
  // shown to admin as their real per-booking profit.
  adminMarginNet: {
    type: Number,
    default: 0
  },
  vendorShare: {
    type: Number,
    default: 0
  },
  // Full admin-facing money trail written at completion by services/commissionService.js:
  // every rate applied, every deduction taken, which side bore which tax, and what each
  // side netted. Stored as a snapshot so the Admin panel shows what was actually paid out
  // rather than re-deriving it from rates that may have changed since.
  // `strict: false` on the sub-schema keeps it forward-compatible as lines are added.
  taxBreakdown: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  commissionStatus: {
    type: String,
    enum: ['pending', 'received', 'none'],
    default: 'none',
    index: true
  },

  // ==========================================
  // 4. PAYMENT INFORMATION
  // ==========================================
  paymentStatus: {
    type: String,
    enum: Object.values(PAYMENT_STATUS),
    default: PAYMENT_STATUS.PENDING,
    index: true
  },
  paymentMethod: {
    type: String, // 'wallet', 'razorpay', 'online', 'cash', 'card', 'plan_benefit'
    default: null
  },
  paymentId: {
    type: String,
    default: null
  },
  razorpayOrderId: {
    type: String,
    default: null,
    index: true
  },
  razorpayPaymentId: {
    type: String,
    default: null
  },
  razorpayQrId: {
    type: String,
    default: null,
    index: true
  },
  vendorQrPayment: {
    status: { type: String, enum: ['pending', 'verified', 'rejected'], default: null },
    utr: { type: String, default: null },
    amount: { type: Number, default: null },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    rejectionReason: { type: String, default: '' }
  },
  // Cash Collection Details
  cashCollected: {
    type: Boolean,
    default: false
  },
  cashCollectedAt: {
    type: Date,
    default: null
  },
  cashCollectedBy: {
    type: String,
    enum: ['vendor', 'worker'],
    default: null
  },
  cashCollectorId: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: 'cashCollectedBy',
    default: null
  },

  // ==========================================
  // 5. ADDRESS INFORMATION
  // ==========================================
  address: {
    type: { type: String, default: 'home' },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: { type: String, required: true },
    landmark: { type: String, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null }
  },

  // The service zone this booking's address resolves into, set once at creation from the
  // customer's coordinates (never trust a client-supplied zoneId). Single source of truth for
  // every zone-scoped admin query (dashboard, reports, transactions, reviews, etc.) — see
  // utils/adminFilterHelper.js.
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },

  // ==========================================
  // 6. SCHEDULING
  // ==========================================
  scheduledDate: {
    type: Date,
    required: [true, 'Scheduled date is required'],
    index: true
  },
  scheduledTime: {
    type: String,
    required: [true, 'Scheduled time is required']
  },
  timeSlot: {
    start: { type: String, required: true },
    end: { type: String, required: true },
    date: { type: String }, // redundant but kept for frontend convenience format
    time: { type: String }  // redundant but kept for frontend convenience format
  },
  rescheduleRequest: {
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', null],
      default: null
    },
    newScheduledDate: { type: Date, default: null },
    newScheduledTime: { type: String, default: null },
    newTimeSlot: {
      start: { type: String },
      end: { type: String }
    },
    requestedAt: { type: Date, default: null },
    // When a pending request auto-expires (vendor never accepted/rejected in time):
    // requestedAt + Settings.rescheduleResponseTimeoutMinutes. Consumed by the periodic
    // bookingAvailabilityScheduler task, which unassigns the vendor and re-broadcasts.
    expiresAt: { type: Date, default: null }
  },
  hasBeenRescheduled: {
    type: Boolean,
    default: false
  },
  // Set when an ADMIN changed the date/time (no vendor/user approval step). Keeps what it was
  // before so the change is auditable. Latest change only; full trail lives in notifications.
  adminReschedule: {
    at: { type: Date, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    reason: { type: String, default: '' },
    previousDate: { type: Date, default: null },
    previousTime: { type: String, default: null },
    previousTimeSlot: {
      start: { type: String },
      end: { type: String }
    }
  },
  // Guards against duplicate "you have a booking scheduled at X" reminder sends.
  reminderSent: {
    type: Boolean,
    default: false
  },

  // ==========================================
  // 7. STATUS & TRACKING
  // ==========================================
  bookingType: {
    type: String,
    enum: ['instant', 'scheduled'],
    default: 'scheduled',
    index: true
  },
  status: {
    type: String,
    enum: Object.values(BOOKING_STATUS),
    default: BOOKING_STATUS.PENDING,
    index: true
  },
  workerResponse: {
    type: String,
    enum: ['PENDING', 'ACCEPTED', 'REJECTED'],
    default: 'PENDING'
  },
  // Admin Manual Assignment tracking
  assignedByAdmin: {
    type: Boolean,
    default: false,
    index: true
  },
  adminAssignExpiresAt: {
    type: Date,
    default: null,
    index: true
  },
  requiredCredits: {
    type: Number,
    default: 0
  },
  deductionAmount: {
    type: Number,
    default: 0
  },
  // Timestamps
  acceptedAt: { type: Date, default: null },
  acceptedDistanceKm: { type: Number, default: null },
  acceptLocation: {
    lat: { type: Number, default: null },
    lng: { type: Number, default: null }
  },
  assignedAt: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  journeyStartedAt: { type: Date, default: null },
  visitedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },

  // ==========================================
  // 8. SECURITY & OTPs
  // ==========================================
  visitOtp: {
    type: String,
    select: false
  },
  paymentOtp: {
    type: String,
    select: false
  },
  customerConfirmationOTP: {
    type: String,
    default: null
  },
  // When true, admin-managed "self" bookings bypass OTP UI/verification flows.
  // Used only for admin self-bookings; regular user flows remain unchanged.
  adminNoOtp: {
    type: Boolean,
    default: false,
    index: true
  },
  customerConfirmed: {
    type: Boolean,
    default: false
  },

  // ==========================================
  // 9. WORK COMPLETION
  // ==========================================
  // ==========================================
  // 9. WORK COMPLETION
  // ==========================================
  workPhotos: [{
    type: String
  }],
  reachedPhotos: [{
    type: String
  }],
  visitLocation: {
    lat: Number,
    lng: Number,
    address: String,
    verifiedAt: Date
  },
  workDoneDetails: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  workDoneApprovalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected', null],
    default: null
  },
  workDoneRejectionReason: {
    type: String,
    default: null
  },
  // Note: Detailed billing (items/parts) is now handled by VendorBill model
  // workDoneDetails and extraCharges are deprecated in favor of VendorBill

  // ==========================================
  // 10. RECONFIRMATION
  // ==========================================
  reconfirmationRequired: {
    type: Boolean,
    default: false
  },
  reconfirmationSentAt: {
    type: Date,
    default: null
  },
  reconfirmedAt: {
    type: Date,
    default: null
  },
  reconfirmationStatus: {
    type: String,
    enum: ['PENDING', 'CONFIRMED', 'MISSED', 'DECLINED'],
    default: null
  },
  bookingRiskStatus: {
    type: String,
    enum: ['NORMAL', 'HIGH'],
    default: 'NORMAL'
  },

  // ==========================================
  // 11. CANCELLATION
  // ==========================================
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, default: null },
  cancelledBy: { type: String, default: null },
  cancelRequestStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected', null],
    default: null
  },
  cancelRequestedBy: {
    type: String,
    enum: ['user', 'vendor', null],
    default: null
  },
  cancelRequestReason: { type: String, default: null },
  cancelRequestAt: { type: Date, default: null },

  // ==========================================
  // 11. REVIEW & RATING
  // ==========================================
  rating: { type: Number, default: null, min: 1, max: 5 },
  review: { type: String, default: null },
  reviewImages: [{ type: String }],
  reviewedAt: { type: Date, default: null },
  isReviewHidden: { type: Boolean, default: false },
  isReviewDeleted: { type: Boolean, default: false },

  // ==========================================
  // 12. SETTLEMENT (Worker/User)
  // ==========================================
  workerPaymentStatus: {
    type: String,
    enum: ['PENDING', 'PAID', 'SUCCESS'],
    default: 'PENDING'
  },
  isWorkerPaid: { type: Boolean, default: false },
  workerPaidAt: { type: Date, default: null },
  finalSettlementStatus: {
    type: String,
    enum: ['PENDING', 'DONE'],
    default: 'PENDING'
  },

  // ==========================================
  // 13. NOTES
  // ==========================================
  vendorNotes: { type: String, default: null },
  workerNotes: { type: String, default: null },

  // Workload and capacity status tracking
  isSelfJob: {
    type: Boolean,
    default: false
  },
  dynamicFields: [{
    fieldId: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceField' },
    name: { type: String },
    label: { type: String },
    value: { type: mongoose.Schema.Types.Mixed }
  }],
  visits: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'BookingVisit'
  }],
  // Multi-visit / subscription lifecycle (single-visit bookings stay at defaults)
  totalVisits: {
    type: Number,
    default: 1,
    min: 1
  },
  completedVisitCount: {
    type: Number,
    default: 0,
    min: 0
  },
  currentVisitNumber: {
    type: Number,
    default: 1,
    min: 1
  },
  workflowType: {
    type: String,
    default: 'single_visit'
  },
  multiVisitReleasedAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  // Add-on cash collected on the spot (vendorBookingController.js#collectAddonCash) is settled
  // immediately — the vendor's share is credited to their wallet and the admin's cut added to
  // their dues right then. These two fields record how much, so processBookingCompletion can
  // subtract it from the final settlement instead of paying/dueing the add-on a second time.
  // They were being written but were NOT declared here, so Mongoose's strict mode silently
  // dropped them on save; the final settlement always read 0 and credited the add-on again.
  addonVendorShareCredited: {
    type: Number,
    default: 0,
    min: 0
  },
  addonCashCollected: {
    type: Number,
    default: 0,
    min: 0
  },
  // MINUTE_BASED services only: the vendor's live service timer (see services/minuteTimerService.js).
  // Started by the vendor after arriving, ended when the work stops. Anything beyond the booked
  // minutes is billed in 10-minute blocks at the service's "Extra ₹/10 min" rate and paid out to
  // the vendor at its "vendor payout extra ₹/10 min" — both frozen here at start so a later
  // price-matrix edit can't change a running job. Server times only; the client just renders them.
  minuteTimer: {
    bookedMinutes: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    elapsedSeconds: { type: Number, default: 0 },
    // ₹ per 10 extra minutes charged to the customer / paid to the vendor (base, before vendor tax cascade)
    ratePer10: { type: Number, default: 0 },
    vendorRatePer10: { type: Number, default: 0 },
    gstIncluded: { type: Boolean, default: true },
    // Filled when the timer ends
    extraBlocks: { type: Number, default: 0 },
    extraMinutes: { type: Number, default: 0 },
    extraCharge: { type: Number, default: 0 },
    // What the customer is actually billed for the extra time, GST included (== extraCharge unless the
    // rate was quoted before GST) — the figure the apps show and the bill line carries.
    extraChargeTotal: { type: Number, default: 0 },
    extraVendorPayout: { type: Number, default: 0 },
    // true once the extra time has been folded into the VendorBill / booking total (at Work Done)
    billed: { type: Boolean, default: false }
  },
  // Total GROSS amount (vendor share + platform commission) already settled across completed
  // intermediate visits, regardless of whether each one was paid cash or online. The final
  // visit's completion (processBookingCompletion) subtracts this from the whole-booking amount
  // before touching wallet.dues/totalCashCollected — without it, a cash intermediate visit's
  // gross would get added to the vendor's dues once when that visit settles and AGAIN when the
  // final visit closes the booking, since that step otherwise dues-up the full booking total.
  multiVisitCollectedAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  loyaltyPointsRedeemed: {
    type: Number,
    default: 0
  },
  // The ₹ amount that loyaltyPointsRedeemed actually discounted off finalAmount — the point
  // count alone isn't enough to reconstruct this later if the redemption rate changes, and
  // commissionService.js needs this rupee figure to keep vendor payout/GST safe from loyalty
  // discounts the same way it's already kept safe from promo discounts.
  loyaltyDiscountAmount: {
    type: Number,
    default: 0
  },
  // ₹/point rate actually used at redemption time — snapshotted so historical reports stay
  // accurate even after Admin changes loyaltyPointsRedemptionRate later.
  loyaltyRedemptionRateApplied: {
    type: Number,
    default: null
  },
  loyaltyPointsEarned: {
    type: Number,
    default: 0
  },
  // Points-per-₹100 / flat-award rates actually used when these points were awarded —
  // snapshotted the same way, even though loyaltyPointsEarned itself is already frozen once set.
  loyaltyEarningRateApplied: {
    type: Number,
    default: null
  },
  loyaltyFixedAwardApplied: {
    type: Number,
    default: null
  },
  loyaltyPointsAwarded: {
    type: Boolean,
    default: false
  },
  loyaltyPointsRefunded: {
    type: Boolean,
    default: false
  },
  // Guards the cancellation-penalty deduction the same way loyaltyPointsRefunded guards the
  // refund just above it — previously unguarded, so a hypothetical re-save after cancellation
  // could deduct the penalty twice.
  loyaltyPenaltyApplied: {
    type: Boolean,
    default: false
  },
  loyaltyPenaltyRateApplied: {
    type: Number,
    default: null
  },
  referralProcessed: {
    type: Boolean,
    default: false
  },
  walletAmountApplied: {
    type: Number,
    default: 0
  },
  walletAmountRefunded: {
    type: Boolean,
    default: false
  },
  codAdvanceAmount: {
    type: Number,
    default: 0
  },

  // ==========================================
  // BILLING — USER GST
  // ==========================================
  userGstNumber: {
    type: String,
    default: null,
    trim: true
  },

  // TDS (u/s 194-O) withheld from the vendor's profit on this booking: tdsPercentage % of tdsBase (the vendor's profit after
  // SGST / CGST / commissions). The vendor's payout (vendorShare) is already net of it; the platform deposits it with the
  // government. Written once at completion (services/commissionService.js).
  vendorTds: { type: Number, default: 0 },
  tdsPercentage: { type: Number, default: 0 },
  tdsBase: { type: Number, default: 0 }
}, {
  timestamps: true
});

// Generate a short, readable booking number (e.g., DM-8F42K) — no 0/O/1/I so it's unambiguous
// read aloud on a support call or typed back by a customer. Must run pre('validate'), not
// pre('save') — bookingNumber is `required: true`, and validation runs BEFORE save hooks, so a
// save hook setting it here would always be too late and every new booking would fail schema
// validation with "bookingNumber is required".
const BOOKING_NUMBER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
bookingSchema.pre('validate', async function (next) {
  if (this.isNew) {
    if (this.bookingNumber && !this.shortReference) {
      this.shortReference = this.bookingNumber;
    } else if (!this.bookingNumber && this.shortReference) {
      this.bookingNumber = this.shortReference;
    } else if (!this.bookingNumber && !this.shortReference) {
      let unique = false;
      let newBookingNo = '';
      let attempts = 0;
      while (!unique && attempts < 10) {
        attempts++;
        let code = '';
        for (let i = 0; i < 5; i++) {
          code += BOOKING_NUMBER_ALPHABET[Math.floor(Math.random() * BOOKING_NUMBER_ALPHABET.length)];
        }
        newBookingNo = `DM-${code}`;
        const existing = await mongoose.model('Booking').findOne({
          $or: [{ bookingNumber: newBookingNo }, { shortReference: newBookingNo }]
        });
        if (!existing) {
          unique = true;
        }
      }
      if (!unique) {
        newBookingNo = `DM-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      }
      this.bookingNumber = newBookingNo;
      this.shortReference = newBookingNo;
    }
  }
  next();
});

bookingSchema.pre('save', async function (next) {
  // Refund loyalty points and wallet applied if cancelled or search failed
  if (this.isModified('status') && (this.status === 'cancelled' || this.status === 'no_vendors')) {
    if (this.loyaltyPointsRedeemed > 0 && !this.loyaltyPointsRefunded) {
      try {
        const User = mongoose.model('User');
        await User.findByIdAndUpdate(this.userId, { $inc: { loyaltyPoints: this.loyaltyPointsRedeemed } });
        console.log(`[LoyaltyPoints] Refunded ${this.loyaltyPointsRedeemed} points to user ${this.userId} due to status change to ${this.status}`);

        const Transaction = mongoose.model('Transaction');
        await Transaction.create({
          userId: this.userId,
          type: 'refund',
          amount: this.loyaltyPointsRedeemed,
          status: 'completed',
          paymentMethod: 'system',
          description: `Refunded ${this.loyaltyPointsRedeemed} Loyalty Points for booking #${this.bookingNumber} (${this.status})`,
          bookingId: this._id,
          metadata: { type: 'loyalty_points', pointsRefunded: this.loyaltyPointsRedeemed }
        });

        this.loyaltyPointsRefunded = true;
      } catch (err) {
        console.error('[LoyaltyPoints] Error refunding points in pre-save hook:', err);
      }
    }

    if (this.walletAmountApplied > 0 && !this.walletAmountRefunded) {
      try {
        const User = mongoose.model('User');
        const userDoc = await User.findByIdAndUpdate(
          this.userId,
          { $inc: { 'wallet.balance': this.walletAmountApplied } },
          { new: true }
        );
        console.log(`[Wallet] Refunded ₹${this.walletAmountApplied} to user ${this.userId} due to status change to ${this.status}`);

        const newBal = userDoc?.wallet?.balance || 0;
        const Transaction = mongoose.model('Transaction');
        await Transaction.create({
          userId: this.userId,
          type: 'refund',
          amount: this.walletAmountApplied,
          status: 'completed',
          paymentMethod: 'system',
          description: `Refunded ₹${this.walletAmountApplied} wallet balance for booking #${this.bookingNumber} (${this.status})`,
          bookingId: this._id,
          balanceBefore: parseFloat((newBal - this.walletAmountApplied).toFixed(2)),
          balanceAfter: newBal
        });

        this.walletAmountRefunded = true;
      } catch (err) {
        console.error('[Wallet] Error refunding wallet balance in pre-save hook:', err);
      }
    }
  }

  // Deduct loyalty points cancellation penalty if booking is cancelled. Guarded by
  // loyaltyPenaltyApplied — mirrors the loyaltyPointsRefunded guard on the refund block above —
  // so a hypothetical re-save after cancellation can never deduct the penalty twice.
  if (this.isModified('status') && this.status === 'cancelled' && !this.loyaltyPenaltyApplied) {
    try {
      const Settings = mongoose.model('Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const cancellationPenalty = globalSettings?.loyaltyPointsCancellationPenalty || 0;

      if (cancellationPenalty > 0) {
        const User = mongoose.model('User');
        const user = await User.findById(this.userId);
        if (user) {
          const penaltyAmount = Math.min(user.loyaltyPoints || 0, cancellationPenalty);
          if (penaltyAmount > 0) {
            user.loyaltyPoints -= penaltyAmount;
            await user.save();

            const Transaction = mongoose.model('Transaction');
            await Transaction.create({
              userId: this.userId,
              type: 'penalty',
              amount: penaltyAmount,
              status: 'completed',
              paymentMethod: 'system',
              description: `Deducted ${penaltyAmount} Loyalty Points as cancellation penalty for booking #${this.bookingNumber}`,
              bookingId: this._id,
              metadata: { type: 'loyalty_points', pointsDeducted: penaltyAmount }
            });
            console.log(`[LoyaltyPoints] Deducted ${penaltyAmount} points from user ${this.userId} as cancellation penalty for booking ${this.bookingNumber}`);
          }
          this.loyaltyPenaltyRateApplied = cancellationPenalty;
        }
      }
      this.loyaltyPenaltyApplied = true;
    } catch (err) {
      console.error('[LoyaltyPoints] Error deducting cancellation penalty points in pre-save hook:', err);
    }
  }

  // An admin penalty that rode on this booking was never collected if the booking is cancelled
  // before any payment — give it back to the customer's pending penalty so it is charged on their
  // next booking instead of silently disappearing. Paid bookings are left to the refund flow.
  if (
    this.isModified('status') && this.status === 'cancelled' &&
    Number(this.penalty) > 0 && !this.penaltyRestored &&
    ['pending', 'failed', undefined, null, ''].includes(this.paymentStatus)
  ) {
    try {
      this.penaltyRestored = true;
      mongoose.model('User').updateOne(
        { _id: this.userId },
        { $inc: { 'wallet.penalty': Number(this.penalty) } }
      ).catch((e) => console.error('[Penalty] Failed to restore penalty on cancel:', e.message));
    } catch (err) {
      console.error('[Penalty] Error restoring penalty on cancel:', err);
    }
  }
  next();
});

// Post-save hook to award loyalty points upon completion
bookingSchema.post('save', async function (doc) {
  if (doc.status === 'completed' && !doc.loyaltyPointsAwarded && (doc.paymentMethod === 'razorpay' || doc.paymentMethod === 'wallet' || doc.paymentMethod === 'online')) {
    try {
      const Settings = mongoose.model('Settings');
      const globalSettings = await Settings.findOne({ type: 'global' }).lean();
      const earningRate = globalSettings?.loyaltyPointsEarningRate !== undefined ? globalSettings.loyaltyPointsEarningRate : 1;
      const fixedAward = globalSettings?.loyaltyPointsFixedCompletionAward || 0;

      // Award points based on amount spent + flat completion award
      const pointsEarned = (Math.floor(doc.finalAmount / 100) * earningRate) + fixedAward;

      if (pointsEarned > 0) {
        await mongoose.model('Booking').findByIdAndUpdate(doc._id, {
          loyaltyPointsEarned: pointsEarned,
          loyaltyPointsAwarded: true,
          // Snapshot the rates actually used — loyaltyPointsEarned itself is already frozen by
          // the loyaltyPointsAwarded guard above, but a historical report can't show "this was
          // earned at 2 pts/₹100" after Admin later changes the rate without this.
          loyaltyEarningRateApplied: earningRate,
          loyaltyFixedAwardApplied: fixedAward
        });

        const User = mongoose.model('User');
        const userDoc = await User.findByIdAndUpdate(
          doc.userId,
          { $inc: { loyaltyPoints: pointsEarned } },
          { new: true }
        );
        console.log(`[LoyaltyPoints] Awarded ${pointsEarned} points to user ${doc.userId} for booking ${doc.bookingNumber}`);

        // Ledger entry — redemption/refund/penalty all already create one of these; earning
        // didn't, which meant loyalty analytics built on Transaction were blind to points issued.
        try {
          const userWalletBal = userDoc?.wallet?.balance || 0;
          const Transaction = mongoose.model('Transaction');
          await Transaction.create({
            userId: doc.userId,
            type: 'credit',
            amount: pointsEarned,
            status: 'completed',
            paymentMethod: 'system',
            description: `Earned ${pointsEarned} Loyalty Points for booking #${doc.bookingNumber}`,
            bookingId: doc._id,
            balanceBefore: userWalletBal,
            balanceAfter: userWalletBal,
            metadata: { type: 'loyalty_points', pointsEarned }
          });
        } catch (txErr) {
          console.error('[LoyaltyPoints] Error creating earn transaction:', txErr);
        }

        // Try creating push/in-app notification
        const { createNotification } = require('../controllers/notificationControllers/notificationController');
        await createNotification({
          userId: doc.userId,
          type: 'loyalty_points_earned',
          title: 'Loyalty Points Earned! 🎁',
          message: `Congratulations! You earned ${pointsEarned} loyalty points from your booking ${doc.bookingNumber}.`,
          relatedId: doc._id,
          relatedType: 'booking',
          pushData: {
            type: 'loyalty_points_earned',
            bookingId: doc._id.toString(),
            link: '/user/rewards'
          }
        });
      } else {
        await mongoose.model('Booking').findByIdAndUpdate(doc._id, { loyaltyPointsAwarded: true });
      }
    } catch (err) {
      console.error('[LoyaltyPoints] Error awarding points post-save:', err);
    }
  }

  // Handle referral reward for the referrer upon referee's first booking completion
  if (doc.bookingKind !== 'revisit' && doc.status === 'completed' && !doc.referralProcessed) {
    try {
      const User = mongoose.model('User');
      const refereeUser = await User.findById(doc.userId);
      if (refereeUser && refereeUser.referredBy && refereeUser.referralStatus === 'pending') {
        const Settings = mongoose.model('Settings');
        const globalSettings = await Settings.findOne({ type: 'global' }).lean();
        const referrerReward = globalSettings?.referralRewardReferrer !== undefined ? globalSettings.referralRewardReferrer : 100;

        if (referrerReward > 0) {
          // Credit referrer's wallet balance
          const updatedReferrer = await User.findByIdAndUpdate(refereeUser.referredBy, {
            $inc: { 'wallet.balance': referrerReward }
          }, { new: true });

          const newReferrerBal = updatedReferrer?.wallet?.balance || 0;
          // Log Transaction for referrer
          const Transaction = mongoose.model('Transaction');
          await Transaction.create({
            userId: refereeUser.referredBy,
            type: 'credit',
            amount: referrerReward,
            status: 'completed',
            paymentMethod: 'system',
            description: `Referral Reward: Your referred friend completed their first booking #${doc.bookingNumber}`,
            bookingId: doc._id,
            balanceBefore: parseFloat((newReferrerBal - referrerReward).toFixed(2)),
            balanceAfter: newReferrerBal
          });

          // Send notification to referrer
          const { createNotification } = require('../controllers/notificationControllers/notificationController');
          await createNotification({
            userId: refereeUser.referredBy,
            type: 'referral_earned',
            title: 'Referral Reward Credited! 🎉',
            message: `Congratulations! You have received ₹${referrerReward} in your wallet because your referred friend, ${refereeUser.name}, completed their first booking.`,
            relatedId: doc._id,
            relatedType: 'booking',
            pushData: {
              type: 'referral_earned',
              bookingId: doc._id.toString(),
              link: '/user/rewards'
            }
          });
        }

        // Update user's referralStatus to rewarded
        refereeUser.referralStatus = 'rewarded';
        await refereeUser.save();

        // Mark booking.referralProcessed = true
        await mongoose.model('Booking').findByIdAndUpdate(doc._id, { referralProcessed: true });
      } else {
        // If not referred or status is not pending, still mark it processed so we don't check again
        await mongoose.model('Booking').findByIdAndUpdate(doc._id, { referralProcessed: true });
      }
    } catch (err) {
      console.error('[Referral] Error processing referrer reward:', err);
    }
  }
});

// Core compound indexes
bookingSchema.index({ userId: 1, status: 1, createdAt: -1 });
bookingSchema.index({ vendorId: 1, status: 1, createdAt: -1 });
bookingSchema.index({ workerId: 1, status: 1, createdAt: -1 });
bookingSchema.index({ scheduledDate: 1, status: 1 });
bookingSchema.index({ paymentStatus: 1, status: 1 });
bookingSchema.index({ 'revisit.originalBookingId': 1, 'revisit.originalBookedItemId': 1, status: 1 });

// ── PERFORMANCE INDEXES (added for wave-scheduler & dashboard queries) ──
// Scheduler: Booking.find({ status: 'searching', waveStartedAt: { $ne: null } })
bookingSchema.index({ status: 1, waveStartedAt: 1 });
// Reject/Accept: Booking.findOne({ notifiedVendors: vendorId, status: ... })
bookingSchema.index({ notifiedVendors: 1, status: 1 });
// Wave filter: potentialVendors.vendorId lookup
bookingSchema.index({ 'potentialVendors.vendorId': 1 });
// Dashboard: $or on { vendorId: null, serviceCategory: ..., status: ... }
bookingSchema.index({ vendorId: 1, serviceCategory: 1, status: 1 });
bookingSchema.index({ vendorId: 1, rating: 1 });

require('./Worker');
require('./Settings');
require('./User');
require('./Transaction');

module.exports = mongoose.model('Booking', bookingSchema);
