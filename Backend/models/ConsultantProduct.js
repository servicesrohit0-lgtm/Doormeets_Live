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

  isActive: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

consultantProductSchema.index({ categoryId: 1, isDeleted: 1, isActive: 1, displayOrder: 1 });

module.exports = mongoose.model('ConsultantProduct', consultantProductSchema);
module.exports.zonePriceSchema = zonePriceSchema;
