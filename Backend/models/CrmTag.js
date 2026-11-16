const mongoose = require('mongoose');

/**
 * Labels the admin creates for the customer-support lists (Admin > Users / Customers).
 *
 *   kind 'tag'      — free labels: "Interested", "Call back", "Wrong number", ...
 *   kind 'priority' — how urgent the call is: "Hot", "Warm", "Cold", ...
 *   kind 'source'   — where the person came from: "Instagram", "Referral", "Walk-in", ...
 *
 * Both live in one collection because the admin creates and edits them the same way; `kind` keeps the
 * two lists apart. A person can carry many tags but only one priority.
 */
const crmTagSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 },
  kind: { type: String, enum: ['tag', 'priority', 'source', 'city'], required: true, index: true },
  // tailwind-free: a plain hex the UI paints the chip with
  color: { type: String, default: '#2563eb', match: /^#[0-9a-fA-F]{6}$/ },
  // priorities are shown most-urgent first; lower sorts first
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }
}, { timestamps: true });

// one name per kind, case-insensitive ("Hot" and "hot" are the same priority)
crmTagSchema.index({ kind: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('CrmTag', crmTagSchema);
