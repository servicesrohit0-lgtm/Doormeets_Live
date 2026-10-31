const mongoose = require('mongoose');

/**
 * One design for every Product page and every Element page of the interior catalog (Admin ->
 * Image based -> Page Design). Content (photos, texts, prices) belongs to each product/element;
 * this only says which sections show and what their headings / button labels say. One document
 * (key 'default'); utils/interiorDesign.js fills in defaults for anything not saved.
 */
const interiorPageDesignSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true, index: true },
  product: { type: mongoose.Schema.Types.Mixed, default: {} },
  element: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

module.exports = mongoose.model('InteriorPageDesign', interiorPageDesignSchema);
