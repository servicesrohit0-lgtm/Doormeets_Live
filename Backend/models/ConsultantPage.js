const mongoose = require('mongoose');
const { zonePriceSchema } = require('./ConsultantProduct');

// One storefront page per IMAGE_CONSULTANT category (e.g. "Sofa Set"): the complete-set price shown
// on top and an admin-built list of content blocks (banner, text, products grid, FAQ, ...). The
// individual products live in ConsultantProduct and are pulled in by a `products` block, so
// re-pricing a product never means re-editing the page. Prices here are indicative only — nothing
// on this page is charged (the consultation booking is; see ConsultantProduct.js).
const blockSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: {
    type: String,
    required: true,
    enum: ['banner', 'heading', 'text', 'image', 'gallery', 'video', 'set_price', 'products', 'features', 'faq', 'spacer']
  },
  enabled: { type: Boolean, default: true },
  // Shape depends on `type`; validated/trimmed in the controller (sanitizeBlock).
  data: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

const priceBreakdownItemSchema = new mongoose.Schema({
  title: { type: String, default: '', trim: true },
  subtitle: { type: String, default: '', trim: true },
  icon: { type: String, default: 'base', trim: true },
  iconUrl: { type: String, default: '', trim: true },
  price: { type: Number, default: 0, min: 0 },
  isIncluded: { type: Boolean, default: false }
}, { _id: false });

const consultantPageSchema = new mongoose.Schema({
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, unique: true, index: true },

  // Concept Tag & Titles
  conceptBadge: { type: String, default: '', trim: true },
  setTitle: { type: String, default: '', trim: true },
  dimensionNote: { type: String, default: '', trim: true }, // e.g. "for up to 8 × 10 ft wall"
  extraCostNote: { type: String, default: '', trim: true }, // e.g. "TV unit & LED lighting cost extra"

  // Complete-set offer (e.g. "3+2 Sofa Set — ₹20,000")
  setPrice: { type: Number, default: 0, min: 0 },
  setMrp: { type: Number, default: 0, min: 0 }, // struck-through original price; 0 = don't show
  setZonePrices: { type: [zonePriceSchema], default: [] }, // per-zone override of the two above

  // Price Breakdown
  priceBreakdown: { type: [priceBreakdownItemSchema], default: [] },
  estimatedTotalNote: { type: String, default: '', trim: true },

  // Material Samples & Extras
  showMaterialSampleBanner: { type: Boolean, default: false },
  materialSampleText: { type: String, default: '', trim: true },

  // Consultation booking bottom bar config
  consultationFee: { type: Number, default: 0, min: 0 },
  consultationNote: { type: String, default: '', trim: true },

  // Heading and short paragraph above the product grid on the customer's room page.
  productsTitle: { type: String, default: '', trim: true },
  productsDescription: { type: String, default: '', trim: true },

  // The ONE vendor consultation requests are sent to. With none assigned the booking falls back to
  // the normal zone/category vendor matching. (The consultation FEE itself lives in the service's
  // Price Matrix — see utils/consultantFee.js.)
  consultantVendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
  setDescription: { type: String, default: '' },
  setIncludes: [{ type: String, trim: true }],
  setImages: [{ type: String }],

  blocks: { type: [blockSchema], default: [] },

  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

module.exports = mongoose.model('ConsultantPage', consultantPageSchema);
