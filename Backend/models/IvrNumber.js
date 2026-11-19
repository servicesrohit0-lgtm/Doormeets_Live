const mongoose = require('mongoose');

/**
 * An IVR number: one phone line support rings customers from (Admin > User Management > IVR Numbers).
 *
 * It is only a line: a name, the number, and the zone(s) it works in (zoneIds; zoneId stays as the first one for older code). Nobody signs in as an IVR
 * number. The Super Admin keeps as many as they have (ten, say) and then, on Today's Calls, assigns
 * calls to them. A zone admin sees the calls assigned to the numbers of their own zone, and nothing
 * the Super Admin has not handed to one of those numbers.
 */
const ivrNumberSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  // Provider agent contacts may be shorter numeric extensions; customer numbers are validated separately.
  number: { type: String, required: true, trim: true, match: /^\d{6,15}$/, unique: true },
  // zoneId = the first zone (kept so older code keeps working); zoneIds = every zone it works in
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true, index: true },
  zoneIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }], default: [], index: true },
  isActive: { type: Boolean, default: true },
  // the zone admin this line belongs to (their own phone). A zone admin with a line sees only the users the
  // Super Admin assigned to it, and their calls to those users go out through it.
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
}, { timestamps: true });

module.exports = mongoose.model('IvrNumber', ivrNumberSchema);
