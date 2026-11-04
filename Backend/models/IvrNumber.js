const mongoose = require('mongoose');

/**
 * An IVR number: one phone line support rings customers from (Admin > User Management > IVR Numbers).
 *
 * It is only a line: a name, the number, and the one zone it works in. Nobody signs in as an IVR
 * number. The Super Admin keeps as many as they have (ten, say) and then, on Today's Calls, assigns
 * calls to them. A zone admin sees the calls assigned to the numbers of their own zone, and nothing
 * the Super Admin has not handed to one of those numbers.
 */
const ivrNumberSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  // Provider agent contacts may be shorter numeric extensions; customer numbers are validated separately.
  number: { type: String, required: true, trim: true, match: /^\d{6,15}$/, unique: true },
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true, index: true },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

module.exports = mongoose.model('IvrNumber', ivrNumberSchema);
