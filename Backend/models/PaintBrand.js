const mongoose = require('mongoose');

// A brand's price list in one line each: a tier (Economy / Premium / Luxury, or a finish) and what
// 1 sq ft of PAINT costs with it. The painter's labour is not in this rate — it is the `labour`
// block below, which the admin fills in per brand.
const packSchema = { _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } };

// The same tier used OUTSIDE: its own paint rate, labour rate (per sq ft per coat) and pack coverage.
const tierExteriorSchema = new mongoose.Schema({
  ratePerSqft: { type: Number, required: true, min: 0 },
  labourRatePerSqft: { type: Number, default: 0, min: 0 },
  packs: { type: [packSchema], default: [] }
}, { _id: false });

const tierSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  ratePerSqft: { type: Number, required: true, min: 0 },
  description: { type: String, default: '', trim: true },
  // what one pack covers (e.g. 1 L = 200 sq ft, 250 ml = 50 sq ft): used for the material list
  packs: { type: [{ _id: false, size: { type: Number, min: 0 }, unit: { type: String, enum: ['L', 'ml', 'kg', 'g'] }, coverageSqft: { type: Number, min: 0 } }], default: [] },
  // null = this tier is not offered for the exterior
  exterior: { type: tierExteriorSchema, default: null },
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
  // How this paint may be put on the wall (PaintApplicationMethod: Roller, Spray ...). The vendor
  // picks one method for the whole quotation and then only sees the brands that allow it.
  // Empty = the brand works with every method (how every brand made before this field behaves).
  applicationMethodIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PaintApplicationMethod' }], default: [] },
  // The painter's labour with this brand: ONE rate per sq ft, for ONE coat. It is charged on putty,
  // primer and the paint alike — each on its own area x the coats the vendor set.
  labour: {
    ratePerSqft: { type: Number, default: 0, min: 0 }
  },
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

