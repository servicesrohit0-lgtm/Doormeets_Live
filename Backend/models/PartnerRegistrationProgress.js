const mongoose = require('mongoose');

/**
 * Where each person stands in the partner registration BEFORE they submit it.
 * The partner account is created only by the last page, so a person who leaves half way has no Vendor record at
 * all; this is how admin still sees who started, which page they stopped on, and can call them.
 * One row per verified phone number. Set by the registration pages (public/progress); closed by the final submit.
 */
const partnerRegistrationProgressSchema = new mongoose.Schema({
  phone: { type: String, required: true, unique: true, trim: true },
  name: { type: String, trim: true, default: '' },
  cityId: { type: mongoose.Schema.Types.ObjectId, ref: 'City', default: null },
  // the page they are on / were last on (1-7), and the furthest page they ever reached
  currentStep: { type: Number, min: 1, max: 7, default: 1 },
  furthestStep: { type: Number, min: 1, max: 7, default: 1 },
  lastActiveAt: { type: Date, default: Date.now, index: true },
  // set when the final submit created the partner account
  completedAt: { type: Date, default: null },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null }
}, { timestamps: true });

partnerRegistrationProgressSchema.index({ completedAt: 1, lastActiveAt: -1 });

module.exports = mongoose.model('PartnerRegistrationProgress', partnerRegistrationProgressSchema);
