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
  isActive: {
    type: Boolean,
    default: true,
    index: true
  }
}, { 
  timestamps: true 
});

module.exports = mongoose.model('PromoCode', promoCodeSchema);
