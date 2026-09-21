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

const consultantPageSchema = new mongoose.Schema({
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, unique: true, index: true },

  // Complete-set offer (e.g. "3+2 Sofa Set — ₹20,000")
  setTitle: { type: String, default: '', trim: true },
  setPrice: { type: Number, default: 0, min: 0 },
  setMrp: { type: Number, default: 0, min: 0 }, // struck-through original price; 0 = don't show
  setZonePrices: { type: [zonePriceSchema], default: [] }, // per-zone override of the two above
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
