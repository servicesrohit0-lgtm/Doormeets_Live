const mongoose = require('mongoose');
const { SERVICE_STATUS } = require('../utils/constants');

/**
 * Category Model
 * Represents service categories (e.g., Electrician, Plumber, Salon, etc.)
 */
const categorySchema = new mongoose.Schema({
  // Frontend matching fields
  title: {
    type: String,
    required: [true, 'Please provide a category title'],
    trim: true,
    index: true
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    lowercase: true
  },
  categoryType: {
    type: String,
    enum: ['service', 'product'],
    default: 'service',
    index: true
  },
  homeIconUrl: {
    type: String,
    default: null
  },
  bannerImage: {
    type: String,
    default: null
  },
  homeBadge: {
    type: String,
    default: null,
    trim: true
  },
  hasSaleBadge: {
    type: Boolean,
    default: false
  },
  showOnHome: {
    type: Boolean,
    default: true,
    index: true
  },
  hasBrands: {
    type: Boolean,
    default: true
  },
  hasSubCategory: {
    type: Boolean,
    default: true
  },
  hasBrand: {
    type: Boolean,
    default: true
  },
  templateId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CategoryTemplate',
    default: null,
    index: true
  },
  enableBrands: {
    type: Boolean,
    default: false
  },
  brandRequired: {
    type: Boolean,
    default: false
  },
  enableConsultantBooking: {
    type: Boolean,
    default: false
  },
  enableWarranty: {
    type: Boolean,
    default: false
  },
  enableMultiVisit: {
    type: Boolean,
    default: false
  },
  enablePricingMatrix: {
    type: Boolean,
    default: true
  },
  isBiddingEnabled: {
    type: Boolean,
    default: false
  },
  minWalletBalance: {
    type: Number,
    default: 0,
    min: 0
  },
  // Minimum cart value for this category. 0 = disabled (no minimum enforced). Below this, a
  // booking is still allowed but the customer's total is topped up to this amount and
  // minCartServiceCharge is added — see userBookingController.createBooking.
  minCartAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  // Flat fee charged only when the cart is below minCartAmount.
  minCartServiceCharge: {
    type: Number,
    default: 0,
    min: 0
  },
  // How minCartServiceCharge is split between the platform and the vendor who does the job.
  // adminShare + vendorShare must equal minCartServiceCharge (validated in categoryController.js)
  // whenever minCartServiceCharge > 0. Snapshotted onto Booking at creation (see
  // userBookingController.createBooking) so a later edit here never changes an already-placed
  // booking's payout math.
  minCartServiceChargeAdminShare: {
    type: Number,
    default: 0,
    min: 0
  },
  minCartServiceChargeVendorShare: {
    type: Number,
    default: 0,
    min: 0
  },
  homeOrder: {
    type: Number,
    default: 0,
    index: true
  },
  // Cities where this category is available
  cityIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'City',
    index: true
  }],
  // Zones where this category is specifically available (Empty = Global / All zones in city)
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
  // Zones where this category is "Coming Soon" while it stays Active everywhere else. A zone in this
  // list sees the category card as Coming Soon even if it is not in zoneIds (see utils/categoryZoneStatus.js).
  comingSoonZoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    index: true
  }],
  // Additional backend fields
  description: {
    type: String,
    trim: true
  },
  imageUrl: {
    type: String,
    default: null
  },
  status: {
    type: String,
    enum: Object.values(SERVICE_STATUS),
    default: SERVICE_STATUS.ACTIVE,
    index: true
  },
  isPopular: {
    type: Boolean,
    default: false,
    index: true
  },
  metaTitle: {
    type: String,
    trim: true
  },
  metaDescription: {
    type: String,
    trim: true
  },
  // No default — only an admin-entered rating/count should ever be shown to users; a category
  // nobody has actually reviewed should read as unrated, not a fabricated "4.8 (9.3 M bookings)".
  rating: {
    type: Number,
    default: null,
    min: 0,
    max: 5
  },
  ratingCount: {
    type: String,
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    default: null,
    index: true
  },
  interestedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: []
  }],
  // Group Category (Urban Company style: one card shows multiple categories)
  isGroupCategory: {
    type: Boolean,
    default: false,
    index: true
  },
  mappedCategories: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category'
  }],
  sacCode: {
    type: String,
    trim: true,
    default: null
  }
}, {
  timestamps: true
});

// Generate slug from title before validation
categorySchema.pre('validate', async function (next) {
  if (this.isModified('title') && !this.slug) {
    this.slug = this.title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/(^-|-$)/g, '');
  }
  next();
});

// Index for faster queries
categorySchema.index({ status: 1, homeOrder: 1 });
categorySchema.index({ isPopular: 1, status: 1 });
categorySchema.index({ showOnHome: 1, homeOrder: 1 });

module.exports = mongoose.model('Category', categorySchema);

