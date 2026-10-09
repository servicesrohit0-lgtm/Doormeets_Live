const mongoose = require('mongoose');

/**
 * Master Product — the top tier of the image-based (interior) catalog, e.g. "TV Wall",
 * "Bed Back Wall". It is a tile on the customer's Interior page and shows several Products
 * (InteriorProduct); each Product is made of Elements (ConsultantProduct rows with
 * isInteriorElement = true).
 *
 *   Master Product (TV Wall) -> Product (Fluted Oak TV Wall) -> Element (Oak Fluted Panel)
 *
 * Products are linked to master products by ticking (InteriorProduct.masterProductIds).
 */
const interiorMasterProductSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, index: true },
  description: { type: String, default: '', trim: true },
  imageUrl: { type: String, default: '' },
  // Old per-master consultation link. The consultation category is now one setting for the whole
  // catalog (InteriorStorefrontConfig.consultationCategoryId); this is only a fallback.
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
  // Empty = shown in every zone (same convention as ImageBox/OfferBanner).
  zoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone', index: true }],
  displayOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  isDeleted: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('InteriorMasterProduct', interiorMasterProductSchema);
