const mongoose = require('mongoose');

/**
 * Cart Model
 * Stores user's cart items per user
 */
const cartItemSchema = new mongoose.Schema({
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: false
  },
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    required: false
  },
  title: {
    type: String,
    required: true
  },
  description: {
    type: String,
    default: ''
  },
  icon: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    required: true
  },
  categoryTitle: {
    type: String,
    default: ''
  },
  categoryIcon: {
    type: String,
    default: null
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  originalPrice: {
    type: Number,
    default: null
  },
  unitPrice: {
    type: Number,
    required: true,
    min: 0
  },
  serviceCount: {
    type: Number,
    default: 1,
    min: 1
  },
  // No default — a rating/review count nobody actually set should read as "not rated yet" on
  // the cart line, not a fabricated "4.8 (10k+)" that made every item look identically reviewed.
  rating: {
    type: String,
    default: null
  },
  reviews: {
    type: String,
    default: null
  },
  // Section / Brand info (from service catalog)
  sectionTitle: {
    type: String,
    default: ''
  },
  sectionIcon: {
    type: String,
    default: null
  },
  sectionId: {
    type: String,
    default: null
  },
  // Card details (matching service catalog structure)
  card: {
    title: String,
    subtitle: String,
    price: Number,
    originalPrice: Number,
    duration: String,
    description: String,
    imageUrl: String,
    features: [String]
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    default: null
  },
  isPriceDisclosed: {
    type: Boolean,
    default: true
  },
  isConsultation: {
    type: Boolean,
    default: false
  },
  dynamicFields: [{
    fieldId: String,
    name: String,
    label: String,
    value: mongoose.Schema.Types.Mixed
  }],
  // Selected Service.variants[] for this line, with per-variant quantity. dynamicFields
  // already carries the display text; these are the identities the server needs to price and
  // pay out each variant from its own Pricing Matrix row.
  selectedVariants: [{
    variantId: { type: mongoose.Schema.Types.ObjectId },
    title: { type: String, default: '' },
    quantity: { type: Number, default: 1 },
    // The variant's own Service.variants[].iconUrl — distinct from this cart line's own `icon`
    // (the parent service's icon). Without this, every UI showing a variant had nothing but the
    // service's shared image to fall back to, so a variant selection always looked identical to
    // its service instead of showing its own picture (e.g. "Regular switch" vs "Power switch").
    iconUrl: { type: String, default: null }
  }],
  serviceType: {
    type: String,
    enum: ['minute_base', 'package_base', 'image_base', 'multi_visit', 'dynamic_base'],
    default: 'package_base'
  },
  // Set when this line was added as ONE individual item picked out of a serviceGroup (e.g.
  // "Distilled Water Filling" out of an Inverter service's options), as opposed to a whole
  // package/service selection. PremiumServiceDetailPage used to infer this after the fact by
  // re-matching item.title against service.serviceGroups[].items[].title every time it needed to
  // decide whether an existing cart line was safe to keep — any mismatch (stale service data,
  // a renamed group item, etc.) made it silently treat a genuine sub-item as "a whole package"
  // and wipe it via removeServiceItems when a second sub-item was added right after. Recording
  // the fact directly at add time removes that guesswork entirely.
  isGroupSubItem: {
    type: Boolean,
    default: false
  },
  workflow: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  // IMAGE_CONSULTANT (serviceType 'image_base') staging — the catalog picks and customer's own
  // uploaded photos, carried through to Booking.selectedConsultantProducts/customerUploadedImages
  // by userBookingController.createBooking when this line is checked out. See ConsultantProduct.js.
  selectedConsultantProducts: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConsultantProduct' },
    name: { type: String, default: '' },
    price: { type: Number, default: 0 },
    image: { type: String, default: '' },
    quantity: { type: Number, default: 1, min: 1, max: 99 },
    isSet: { type: Boolean, default: false }
  }],
  customerUploadedImages: [{
    type: String
  }]
}, { _id: true });

const cartSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true
  },
  items: [cartItemSchema],
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  // addToCart does a read -> modify items[] in memory -> save() round trip. Two adds fired close
  // together (e.g. add an Electrician item, then immediately navigate to a different service and
  // add that one too — the exact BUG-031 scenario) can both read the cart before either has
  // saved; the second save then overwrites the first's item with no idea it ever existed, since
  // Mongoose's default document.save() has no built-in check for this. optimisticConcurrency
  // makes save() compare the document's version against what's actually in the DB and throw a
  // VersionError on a stale write instead of silently clobbering it — addToCart retries on that
  // error (re-reading the now-current cart) rather than losing the earlier item.
  optimisticConcurrency: true
});

// Update updatedAt on save
cartSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

module.exports = mongoose.model('Cart', cartSchema);

