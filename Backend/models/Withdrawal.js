const mongoose = require('mongoose');

const withdrawalSchema = new mongoose.Schema({
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: false
  },
  workerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Worker',
    required: false,
    index: true
  },
  userType: {
    type: String,
    enum: ['vendor', 'worker'],
    default: 'vendor'
  },
  // Copied from the requesting vendor's/worker's zone at creation time, so a Zone Admin's
  // payout/withdrawal views can be scoped without joining back to Vendor.
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  amount: {
    type: Number,
    required: true,
    min: [1, 'Withdrawal amount must be at least 1']
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  requestDate: {
    type: Date,
    default: Date.now
  },
  processedDate: {
    type: Date
  },
  processedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User' // Admin ID
  },
  transactionReference: {
    type: String // Bank reference number or UPI ID used
  },
  adminNotes: {
    type: String
  },
  rejectionReason: {
    type: String
  },
  bankDetails: {
    accountNumber: String,
    ifscCode: String,
    accountHolderName: String,
    bankName: String,
    upiId: String
  },
  // The ONLY deduction applied at approval (see settlementController.approveWithdrawal): TDS.
  // vendor.wallet.earnings is already net of Platform Commission (Admin → Commission is deducted
  // once, at booking settlement — see applyVendorWalletSettlement in commissionService.js), and
  // there used to also be a separate "platform fee" cut on top. Both were removed — deducting
  // either again here double- or triple-charged the vendor on money already net of them.
  tdsRate: {
    type: Number,
    default: 1 // Default 1% TDS, u/s 194-O
  },
  tdsAmount: {
    type: Number,
    default: 0
  },
  netAmount: {
    type: Number, // Amount actually transferred to vendor (amount - tdsAmount)
    default: 0
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Withdrawal', withdrawalSchema);
