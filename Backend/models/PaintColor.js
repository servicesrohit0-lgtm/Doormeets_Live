const mongoose = require('mongoose');

/**
 * A paint colour the vendor can pick for a wall / ceiling (Catalog > Painting > Colours).
 * Belongs to one brand. `ratePerSqft` is the extra charged per sq ft of the wall it is used on
 * (0 for ordinary shades, more for special ones) — it is added to the quotation as its own line.
 */
const paintColorSchema = new mongoose.Schema({
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaintBrand', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  code: { type: String, required: true, trim: true, maxlength: 40 }, // brand shade no. or a hex like #D7C4B0
  hex: { type: String, default: '', trim: true, maxlength: 9 },       // swatch colour when there is no image
  image: { type: String, default: '' },
  ratePerSqft: { type: Number, default: 0, min: 0 },
  status: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false }
}, { timestamps: true });

paintColorSchema.index({ brandId: 1, code: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

module.exports = mongoose.model('PaintColor', paintColorSchema);
