const mongoose = require('mongoose');

// The lead-acceptance fee a vendor pays when they accept a booking is no longer platform revenue —
// it is HELD (frozen) against that booking and handed back when the work is done (or the booking is
// cancelled). One row per (booking, vendor): `status` flips held -> released exactly once, which is
// what makes the release idempotent no matter how many completion paths fire.
const leadFeeHoldSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null },
  amount: { type: Number, required: true },        // ₹ held
  credits: { type: Number, required: true },       // the same hold in wallet Credits
  // How the ₹ was taken out of the vendor's balance buckets, so the release puts back exactly that.
  fromIncentives: { type: Number, default: 0 },
  fromEarnings: { type: Number, default: 0 },
  status: { type: String, enum: ['held', 'released'], default: 'held', index: true },
  releaseReason: { type: String, enum: ['work_done', 'cancelled', 'admin', null], default: null },
  heldAt: { type: Date, default: Date.now },
  releasedAt: { type: Date, default: null }
}, { timestamps: true });

leadFeeHoldSchema.index({ bookingId: 1, vendorId: 1 }, { unique: true });

module.exports = mongoose.model('LeadFeeHold', leadFeeHoldSchema);
