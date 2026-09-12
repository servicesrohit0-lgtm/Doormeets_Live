const mongoose = require('mongoose');

const subscriptionTransactionSchema = new mongoose.Schema({
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: true
  },
  planId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SubscriptionPlan',
    required: false,
    default: null
  },
  amount: {
    type: Number,
    required: true,
    default: 0
  },
  razorpay_order_id: {
    type: String,
    required: false,
    default: ''
  },
  razorpay_payment_id: {
    type: String,
    required: false,
    default: ''
  },
  paymentMethod: {
    type: String,
    enum: ['razorpay', 'admin_grant', 'admin_extension', 'manual'],
    default: 'razorpay'
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  startDate: {
    type: Date,
    required: true
  },
  endDate: {
    type: Date,
    required: true
  },
  status: {
    type: String,
    enum: ['captured', 'failed', 'refunded'],
    default: 'captured'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('SubscriptionTransaction', subscriptionTransactionSchema);
