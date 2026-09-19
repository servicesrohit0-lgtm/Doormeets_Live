const mongoose = require('mongoose');

const promoCodeSchema = new mongoose.Schema({
  code: {
    type: String,
    required: [true, 'Promo code is required'],
    unique: true,
    uppercase: true,
    trim: true,
    index: true
  },
  discountType: {
    type: String,
    enum: ['percentage', 'flat'],
    required: [true, 'Discount type is required']
  },
  discountValue: {
    type: Number,
    required: [true, 'Discount value is required'],
    min: [0, 'Discount value cannot be negative']
  },
  maxDiscountAmount: {
    type: Number, // Cap on percentage discount
    default: null
  },
  minOrderValue: {
    type: Number,
    default: 0
  },
  maxDiscountQty: {
    type: Number,
    default: null
  },
  appliesTo: {
    type: String,
    enum: ['all', 'service', 'category'],
    default: 'all'
  },
  // Zones this promo is scoped to. Empty = global (available in every zone), same convention
  // as Category.zoneIds. A Zone Admin creating a promo can only scope it to their own zone.
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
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
  // Only meaningful when appliesTo === 'service': limits the promo to these variants of that
  // service (Service.variants[]._id). Empty = every variant. Enforced in utils/promoValidator.js
  // against the variants actually booked, and always cleared when the scope isn't a single service.
  variantIds: [{
    type: mongoose.Schema.Types.ObjectId
  }],
  // Per-service exceptions to `discountValue`, for a category/all-scoped promo where the default
  // % would push admin's margin (its 50% share, see utils/promoValidator.js's split) negative on
  // some services but not others. Admin sets a lower value here for just those flagged services
  // (surfaced by GET /admin/promos/margin-preview) instead of the whole promo being blocked or
  // silently capped at redemption time. Same discountType as the promo itself — only the value
  // differs per service.
  serviceOverrides: [{
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true
    },
    discountValue: {
      type: Number,
      required: true,
      min: [0, 'Override discount value cannot be negative']
    },
    _id: false
  }],
  expiryDate: {
    type: Date,
    required: [true, 'Expiry date is required']
  },
  usageLimit: {
    type: Number, // Total max uses globally
    default: null
  },
  usageCount: {
    type: Number,
    default: 0
  },
  // Max times a SINGLE user may redeem this code. null = unlimited per user (the historical
  // behaviour, so existing promos are unaffected until an admin sets a value). Enforced in
  // utils/promoValidator.js by counting this user's prior bookings that carry this promo —
  // Booking.promoCodeId/promoApplied is the ledger, so there is no separate table to keep in sync.
  perUserLimit: {
    type: Number,
    default: null,
    min: [1, 'Per-user limit must be at least 1']
  },
  // Welcome offer: redeemable only by a customer who has never booked before.
  // "Never booked" ignores bookings the customer cancelled or that were rejected, so an
  // accidental cancellation doesn't burn their welcome offer. Re-use farming (book → cancel →
  // rebook with the same code) is blocked separately: a first-booking promo is implicitly
  // capped at one redemption per user, and that ledger counts cancelled bookings too.
  // See utils/promoValidator.js.
  firstBookingOnly: {
    type: Boolean,
    default: false
  },
  // Who may redeem this code at all. 'all' = every customer (today's only behaviour, and the
  // default so existing promos are unaffected). 'specific' restricts redemption to exactly the
  // customers listed in allowedUserIds — enforced in utils/promoValidator.js.
  userScope: {
    type: String,
    enum: ['all', 'specific'],
    default: 'all'
  },
  // Only meaningful when userScope === 'specific'. Always cleared back to [] when userScope
  // switches to 'all' (see promoController.createPromo/updatePromo) so a stale list can never
  // linger and silently re-restrict a promo the admin meant to open up to everyone.
  allowedUserIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  // Independent of userScope: a hidden promo is never shown in the customer-facing "available
  // offers" list (getActivePublicPromos), for 'all' users or for the specific ones it targets —
  // it is still fully redeemable if the exact code is typed in at checkout. Lets an admin run a
  // code that's shared privately (SMS, WhatsApp, influencer) without it leaking into the public
  // offers feed.
  isHidden: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('PromoCode', promoCodeSchema);
