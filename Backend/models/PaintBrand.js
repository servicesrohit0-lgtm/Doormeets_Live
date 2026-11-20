const mongoose = require('mongoose');

// A brand's price list in one line each: a tier (Economy / Premium / Luxury, or a finish) and what
// 1 sq ft costs with it — paint AND labour together. This is all the admin sets per brand.
const tierSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  ratePerSqft: { type: Number, required: true, min: 0 },
  description: { type: String, default: '', trim: true },
  // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
  packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
  status: { type: Boolean, default: true }
}, { _id: true });

const paintBrandSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  logo: {
    url: { type: String, default: null },
    publicId: { type: String, default: null }
  },
  description: { type: String, default: '' },
  tiers: { type: [tierSchema], default: [] },
  status: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

// Partial indexes to ensure uniqueness only among active (non-deleted) brands
paintBrandSchema.index(
  { name: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
paintBrandSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);

module.exports = mongoose.model('PaintBrand', paintBrandSchema);

