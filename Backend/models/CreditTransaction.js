const mongoose = require('mongoose');

const creditTransactionSchema = new mongoose.Schema({
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: true,
    index: true
  },
  type: {
    type: String,
    enum: ['purchase', 'lead_deduct', 'lead_freeze', 'lead_unfreeze', 'refund', 'penalty', 'job_earning', 'admin_adjustment'],
    required: true
  },
  amount: {
    type: Number, // Amount in Credits. Positive for purchase/earning/refund, Negative for lead_deduct/penalty
    required: true
  },
  description: {
    type: String,
    default: ''
  },
  referenceId: {
    type: mongoose.Schema.Types.ObjectId, // Could be Booking ID or Payment ID
    default: null
  },
  bookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking',
    default: null
  },
  paymentDetails: {
    razorpayOrderId: String,
    razorpayPaymentId: String,
    packageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CreditPackage',
      default: null
    }
  },
  // Money side of a 'purchase' — GST was always being charged at checkout (see
  // vendorWalletController.js#purchaseCredits) but never persisted anywhere, so admin had no way
  // to see how much GST credit sales actually generated. Only meaningful for type: 'purchase'.
  basePrice: { type: Number, default: 0 },     // package price at purchase time (₹, pre-GST)
  gstPercentage: { type: Number, default: 0 }, // rate actually applied at checkout
  gstAmount: { type: Number, default: 0 },     // ₹ GST collected
  totalPaid: { type: Number, default: 0 }      // basePrice + gstAmount = what left the vendor's card
}, {
  timestamps: true
});

module.exports = mongoose.models.CreditTransaction || mongoose.model('CreditTransaction', creditTransactionSchema);
