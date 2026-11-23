const mongoose = require('mongoose');

/**
 * What admin controls on the partner (vendor) registration flow: the declaration / consent shown on
 * the last page, next to the "I agree" tick the partner must give before submitting.
 * One document. `version` goes up whenever the wording changes, so each partner's acceptance can be
 * matched to the text they actually saw.
 */
const partnerRegistrationConfigSchema = new mongoose.Schema({
  consentTitle: { type: String, default: '', trim: true },
  consentText: { type: String, default: '' },
  version: { type: Number, default: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

module.exports = mongoose.model('PartnerRegistrationConfig', partnerRegistrationConfigSchema);
