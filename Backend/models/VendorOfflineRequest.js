const mongoose = require('mongoose');

/**
 * Vendor-scheduled offline windows — require admin approval before applying.
 */
const vendorOfflineRequestSchema = new mongoose.Schema({
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: true,
    index: true
  },
  type: {
    type: String,
    enum: ['full_day', 'hours'],
    required: true
  },
  /** YYYY-MM-DD (IST calendar day) — must be after today */
  startDate: {
    type: String,
    required: true,
    trim: true
  },
  /** YYYY-MM-DD — for full_day multi-day; for hours must equal startDate */
  endDate: {
    type: String,
    required: true,
    trim: true
  },
  /** HH:mm (24h) — required when type === hours */
  startTime: {
    type: String,
    default: null,
    trim: true
  },
  endTime: {
    type: String,
    default: null,
    trim: true
  },
  reason: {
    type: String,
    trim: true,
    default: ''
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'cancelled', 'active', 'completed'],
    default: 'pending',
    index: true
  },
  adminNote: {
    type: String,
    trim: true,
    default: ''
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  reviewedAt: {
    type: Date,
    default: null
  },
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  cancelledAt: {
    type: Date,
    default: null
  },
  appliedAt: {
    type: Date,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  /** Resolved window boundaries (UTC instants) set on approval for fast scheduler queries */
  windowStart: {
    type: Date,
    default: null,
    index: true
  },
  windowEnd: {
    type: Date,
    default: null,
    index: true
  }
}, {
  timestamps: true
});

vendorOfflineRequestSchema.index({ vendorId: 1, status: 1, createdAt: -1 });
vendorOfflineRequestSchema.index({ status: 1, windowStart: 1, windowEnd: 1 });

module.exports = mongoose.model('VendorOfflineRequest', vendorOfflineRequestSchema);
