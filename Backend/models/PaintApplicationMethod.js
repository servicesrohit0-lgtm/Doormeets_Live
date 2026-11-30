const mongoose = require('mongoose');

/**
 * How the paint is put on the wall — Roller, Spray, Brush ... (Catalog > Painting > Rates).
 * This is the "main category" of a painting quotation: the vendor picks ONE for the whole quote, and
 * only the brands admin marked for that method can be used with it.
 *
 * The labour rate itself is NOT here: it is one rate per brand (PaintBrand.labour.ratePerSqft).
 */
const paintApplicationMethodSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, default: '', trim: true, maxlength: 200 },
  status: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0 },
  isDeleted: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

// One live method per name (a deleted one never blocks a new one).
paintApplicationMethodSchema.index({ name: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

module.exports = mongoose.model('PaintApplicationMethod', paintApplicationMethodSchema);
