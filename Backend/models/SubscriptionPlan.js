const mongoose = require('mongoose');

const subscriptionPlanSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  // Optional "was" price shown struck-through next to `price` on the vendor plan card
  // (e.g. originalPrice: 1000, price: 700 -> "₹1000 ₹700"). Leave 0/blank for no strike-through.
  originalPrice: {
    type: Number,
    min: 0,
    default: 0
  },
  duration: {
    type: Number,
    required: true, // in days
    min: 1
  },
  description: {
    type: String,
    trim: true
  },
  features: [{
    type: String,
    trim: true
  }],
  // Free-text badge shown on the vendor-facing plan card (e.g. "MOST POPULAR", "BEST VALUE") —
  // admin types whatever they want here; empty means no badge at all. Replaces the old isPopular
  // boolean, which only ever produced the one fixed "MOST POPULAR" label.
  badgeText: {
    type: String,
    trim: true,
    default: ''
  },
  status: {
    type: String,
    enum: ['active', 'hide'],
    default: 'active'
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

module.exports = mongoose.model('SubscriptionPlan', subscriptionPlanSchema);
