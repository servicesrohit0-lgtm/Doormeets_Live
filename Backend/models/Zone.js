const mongoose = require('mongoose');

/**
 * Zone Model
 * Manages service zones for geofencing capabilities.
 * A zone is defined as a closed polygon on the map.
 */
const zoneSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a zone name'],
    trim: true,
    unique: true
  },
  coordinates: {
    type: {
      type: String,
      enum: ['Polygon'],
      default: 'Polygon',
      required: true
    },
    // Array of rings, each ring is an array of coordinates [longitude, latitude]
    coordinates: {
      type: [[[Number]]],
      required: [true, 'Coordinates polygon is required']
    }
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  isComingSoon: {
    type: Boolean,
    default: false,
    index: true
  },
  // Lets an admin pause NEW orders/bookings in this zone without hiding the zone or its
  // categories from the platform — browsing stays exactly as it is. Only order/booking
  // creation is blocked, and the customer sees `pausedMessage` instead of a generic error.
  isOrderingPaused: {
    type: Boolean,
    default: false,
    index: true
  },
  pausedMessage: {
    type: String,
    trim: true,
    default: ''
  },
  // Which ways of paying customers get when they book in this zone (Admin > Settings > Zone-wise payments).
  // COD off = only online payment is offered; online off = only pay at home.
  codEnabled: { type: Boolean, default: true },
  onlinePaymentEnabled: { type: Boolean, default: true },
  displayOrder: {
    type: Number,
    default: 0
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  }
}, {
  timestamps: true
});

// Index the coordinates array for fast 2dsphere queries (point in polygon matching)
zoneSchema.index({ coordinates: '2dsphere' });

module.exports = mongoose.model('Zone', zoneSchema);
