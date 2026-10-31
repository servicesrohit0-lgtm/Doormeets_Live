const mongoose = require('mongoose');

/**
 * Product — the middle tier of the image-based (interior) catalog, e.g. "Fluted Oak TV Wall".
 *
 *   Master Product (TV Wall) -> Product (Fluted Oak TV Wall) -> Element (Oak Fluted Panel)
 *
 * Products, master products and elements are separate libraries that are linked by ticking:
 *   - masterProductIds: the master products this product is shown under (one or more)
 *   - elements:         the elements it is made of, with how this product uses each one
 *
 * A product has no price of its own: it is the sum of its element lines
 * (element price x quantity). See utils/interiorPricing.js.
 */
const elementLineSchema = new mongoose.Schema({
  elementId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConsultantProduct', required: true },
  quantity: { type: Number, default: 1, min: 1 },
  isOptional: { type: Boolean, default: false }, // add-on: "+ ₹", not part of "Starts at"
  lineTitle: { type: String, default: '', trim: true }, // row label in price details (defaults to element name)
  shortNote: { type: String, default: '', trim: true }, // row sub-label, e.g. "Includes oak fluted panel"
  lineIcon: { type: String, default: 'base', trim: true } // base | tv | led | install | sofa | custom
}, { _id: false });

const interiorProductSchema = new mongoose.Schema({
  masterProductIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'InteriorMasterProduct', index: true }],
  // Before products could sit under several master products they had exactly one. Kept only so
  // scripts/migrateInteriorCatalog.js can move old rows into masterProductIds; not used otherwise.
  masterProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'InteriorMasterProduct', default: null },
  elements: { type: [elementLineSchema], default: [] },

  title: { type: String, required: true, trim: true },
  // Page Builder fields
  conceptBadge: { type: String, default: '', trim: true }, // e.g. "COMPLETE WALL CONCEPT"
  description: { type: String, default: '', trim: true },
  dimensionNote: { type: String, default: '', trim: true }, // e.g. "for up to 8 × 10 ft wall"
  extraCostNote: { type: String, default: '', trim: true }, // e.g. "TV unit & LED lighting cost extra"
  images: [{ type: String }], // hero carousel; the first one is the cover image
  estimatedTotalNote: { type: String, default: '', trim: true },
  showMaterialSampleBanner: { type: Boolean, default: false },
  materialSampleText: { type: String, default: '', trim: true },
  consultationNote: { type: String, default: '', trim: true }, // e.g. "Adjusted in final bill"
  faqs: [{
    q: { type: String, default: '', trim: true },
    a: { type: String, default: '', trim: true }
  }],
  // Ordered, per-product page-builder sections (gallery, recommendations, warranty, etc.).
  pageSections: { type: [mongoose.Schema.Types.Mixed], default: [] },

  // Custom admin product-library filters. These do not affect customer-side categories.
  filterIds: { type: [String], default: [] },

  // "Inspired Spaces" strip on the customer's Interior page: only products ticked here, in this order.
  showInInspired: { type: Boolean, default: false },
  inspiredOrder: { type: Number, default: 0 },

  displayOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  isDeleted: { type: Boolean, default: false }
}, { timestamps: true });

interiorProductSchema.index({ isDeleted: 1, isActive: 1, displayOrder: 1 });
interiorProductSchema.index({ 'elements.elementId': 1 });

module.exports = mongoose.model('InteriorProduct', interiorProductSchema);
