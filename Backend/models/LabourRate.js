const mongoose = require('mongoose');

const labourRateSchema = new mongoose.Schema({
  workType: { type: String, required: true }, // e.g. FRESH, REGULAR, EXTERIOR
  application: { type: String, enum: ['INTERIOR', 'EXTERIOR'], required: true },
  includes: [{ type: String }], // Array of items included e.g. ["PUTTY", "PRIMER", "PAINT"]
  pricePerSqft: { type: Number, required: true, min: 0 },
  // ANY = applies regardless of which painter category worked the job (the default, so every
  // rate created before this field existed keeps behaving exactly as it did). POD/SMB rows let
  // admin price the two painter categories differently — resolved by paintingRoomCalculator.
  painterCategory: { type: String, enum: ['ANY', 'POD', 'SMB'], default: 'ANY' },
  // Which wall/ceiling prep this rate covers — ANY (default) matches every repair type, so
  // existing rows keep behaving as a flat per-application rate. A NONE/PUTTY/PRIMER row lets
  // admin price prep work differently, resolved by an exact-then-ANY lookup rather than fuzzy
  // string matching against `includes`.
  repairType: { type: String, enum: ['ANY', 'NONE', 'PUTTY', 'PRIMER'], default: 'ANY' },
  status: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('LabourRate', labourRateSchema);
