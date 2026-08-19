const mongoose = require('mongoose');

const bookingVisitSchema = new mongoose.Schema({
  bookingId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Booking', 
    required: true, 
    index: true 
  },
  visitNumber: { 
    type: Number, 
    required: true 
  },
  title: { 
    type: String, 
    required: true 
  },
  scheduledDate: { 
    type: Date, 
    required: true 
  },
  status: { 
    type: String, 
    enum: ['pending', 'assigned', 'on_the_way', 'in_progress', 'completed', 'cancelled'], 
    default: 'pending' 
  },
  journeyStartedAt: {
    type: Date,
    default: null
  },
  visitedAt: {
    type: Date,
    default: null
  },
  workDoneAt: {
    type: Date,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  visitLocation: {
    lat: Number,
    lng: Number,
    verifiedAt: Date
  },
  workPhotos: [{
    type: String
  }],
  earningsReleasedAmount: {
    type: Number,
    default: 0
  },
  earningsReleasedAt: {
    type: Date,
    default: null
  },
  // How this visit's own payment was actually settled — set only once settleIntermediateVisitPayment
  // (visitLifecycleService.js) runs, i.e. after real money has changed hands for this visit, never
  // at "work done" time.
  paymentMethod: {
    type: String,
    enum: ['cash', 'online', null],
    default: null
  },
  cashCollected: {
    type: Boolean,
    default: false
  },
  // Guards the "your visit is today" push in bookingAvailabilityScheduler.js so it fires once
  // per visit instead of once per scheduler tick.
  visitReminderSent: {
    type: Boolean,
    default: false
  },
  workerId: {
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Worker', 
    default: null 
  },
  completedAt: { 
    type: Date, 
    default: null 
  },
  otp: { 
    type: String 
  }
}, { 
  timestamps: true 
});

module.exports = mongoose.model('BookingVisit', bookingVisitSchema);
