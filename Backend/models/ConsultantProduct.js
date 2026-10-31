const mongoose = require('mongoose');

// Products an admin curates for an IMAGE_CONSULTANT-template category (e.g. "Sofa Consultation" ->
// a catalog of sofa models the customer can browse/select before booking a vendor visit). This is
// NOT an ecommerce item — nothing here is purchased directly; selecting one just tells the vendor
// what the customer has in mind for the consultation (see Booking.selectedConsultantProducts).
// Modeled on PaintProduct.js's name/price/images[] shape, stripped of the paint-domain fields
// (brandId/application/productType/finish/coverage) since this catalog is generic across any
// IMAGE_CONSULTANT category, not scoped to one vertical.
// Per-zone override of a product's / set's price (the Pricing tab's matrix). No row for a zone =
// the default price applies there; a row with isActive:false hides the item in that zone.
const zonePriceSchema = new mongoose.Schema({
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true },
  price: { type: Number, default: 0, min: 0 },
  mrp: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true }
}, { _id: false });

const consultantProductSchema = new mongoose.Schema({
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  price: { type: Number, default: 0, min: 0 }, // default (all-zones) indicative price; not charged directly
  mrp: { type: Number, default: 0, min: 0 }, // struck-through original price; 0 = don't show
  zonePrices: { type: [zonePriceSchema], default: [] },

  images: [{
    url: { type: String, required: true },
    publicId: { type: String, required: true }
  }],

  features: [{ type: String, trim: true }],

  // Dynamic Element Page Builder fields
  elementCode: { type: String, default: '', trim: true }, // e.g. "DM-WP-OF-001"
  breadcrumb: { type: String, default: '', trim: true }, // e.g. "Fluted Oak TV Wall > Element"
  badge: { type: String, default: '', trim: true }, // e.g. "Included in this design"
  subtitle: { type: String, default: '', trim: true },
  priceUnit: { type: String, default: 'piece', trim: true }, // e.g. "piece", "sq ft", "unit", "set"
  deliveryNote: { type: String, default: 'Delivery & other charges included', trim: true },
  specifications: [{
    icon: { type: String, default: 'box', trim: true },
    iconUrl: { type: String, default: '', trim: true },
    label: { type: String, default: '', trim: true },
    value: { type: String, default: '', trim: true }
  }],
  includedItems: [{ type: String, trim: true }],
  accordions: [{
    title: { type: String, default: '', trim: true },
    content: { type: String, default: '', trim: true }
  }],
  disclaimer: { type: String, default: 'Actual product colour may vary slightly from screen and physical samples.', trim: true },
  // Ordered page-builder sections used by interior Elements.
  pageSections: { type: [mongoose.Schema.Types.Mixed], default: [] },

  // Interior catalog (Master Product -> Product -> Element): true = this row is an Element of that
  // catalog. Elements are a library linked into products through InteriorProduct.elements, so they
  // never show on an old category page / old admin product list (those queries skip them).
  isInteriorElement: { type: Boolean, default: false, index: true },
  // Legacy fields of the first version (element tied to one product). Only read by
  // scripts/migrateInteriorCatalog.js; the per-product values now live on InteriorProduct.elements.
  interiorProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'InteriorProduct', default: null },
  quantity: { type: Number, default: 1, min: 1 },
  isOptional: { type: Boolean, default: false },
  lineTitle: { type: String, default: '', trim: true },
  shortNote: { type: String, default: '', trim: true },
  lineIcon: { type: String, default: 'base', trim: true },

  isActive: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

consultantProductSchema.index({ categoryId: 1, isDeleted: 1, isActive: 1, displayOrder: 1 });

module.exports = mongoose.model('ConsultantProduct', consultantProductSchema);
module.exports.zonePriceSchema = zonePriceSchema;
