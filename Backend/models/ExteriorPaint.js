const mongoose = require('mongoose');

/**
 * Paint for the OUTSIDE of a building — kept apart from the interior brands (PaintBrand) because it
 * is a different product with its own price, and the vendor picks it on the exterior page of a
 * quotation (front / back / side sizes), not per room.
 *
 * Two rates, both per sq ft of the painted face:
 *   ratePerSqft        the paint itself (what the customer is charged for material)
 *   labourRatePerSqft  the painter's labour, charged per sq ft PER COAT
 *
 * Putty and primer on an exterior face use the same rates as the interior (PaintingRateCard for the
 * material, the quotation's brand for the labour), so admin sets them in one place only.
 */
const exteriorPaintSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', trim: true, maxlength: 200 },
  ratePerSqft: { type: Number, default: 0, min: 0 },
  labourRatePerSqft: { type: Number, default: 0, min: 0 },
  // what one pack covers (e.g. 1 L = 150 sq ft): used for the material list
  packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
  // the shades of this paint the vendor can pick for a side; `ratePerSqft` is the extra a shade costs
  colors: [{
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, required: true, trim: true, maxlength: 40 },
    hex: { type: String, default: '', trim: true, maxlength: 9 },
    image: { type: String, default: '' },
    ratePerSqft: { type: Number, default: 0, min: 0 },
    status: { type: Boolean, default: true }
  }],
  status: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

exteriorPaintSchema.index({ name: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

module.exports = mongoose.model('ExteriorPaint', exteriorPaintSchema);
