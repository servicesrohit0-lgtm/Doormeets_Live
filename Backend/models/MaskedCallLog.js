const mongoose = require('mongoose');

const maskedCallLogSchema = new mongoose.Schema({
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
  initiatorRole: { type: String, enum: ['USER', 'VENDOR', 'WORKER'], required: true },
  initiatorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  professionalType: { type: String, enum: ['Vendor', 'Worker'], required: true },
  professionalId: { type: mongoose.Schema.Types.ObjectId, required: true },
  provider: { type: String, default: 'bulksmsplans' },
  providerCallId: { type: String, default: '' },
  firstDial: { type: String, enum: ['agent', 'receiver'], required: true },
  status: { type: String, enum: ['initiated', 'failed'], required: true },
  errorMessage: { type: String, default: '' }
}, { timestamps: true });

maskedCallLogSchema.index({ bookingId: 1, createdAt: -1 });

module.exports = mongoose.model('MaskedCallLog', maskedCallLogSchema);
