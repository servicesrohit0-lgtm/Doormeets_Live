const mongoose = require('mongoose');

const workerSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    trim: true,
    sparse: true,
    default: null
  },
  phone: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  // Not required — a vendor adding their own worker collects this upfront, but admin's quick-add
  // form (name + phone + categories only) doesn't, and can be filled in later. Nothing else in
  // the app gates on this being present.
  aadhar: {
    number: {
      type: String,
      trim: true,
      default: null
    },
    document: {
      type: String, // URL to stored doc
      default: null
    }
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    default: null,
    index: true
  },
  // Copied from the owning vendor's zone at creation time, so a Zone Admin's worker views can
  // be scoped without joining back to Vendor.
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone'
  }],
  serviceCategories: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category'
  }],
  skills: [{
    type: String
  }],
  address: {
    addressLine1: String,
    city: String,
    state: String,
    pincode: String
  },
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'suspended'],
    default: 'pending',
    index: true
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'suspended', 'ONLINE', 'OFFLINE', 'BUSY'],
    default: 'active',
    index: true
  },
  profilePhoto: {
    type: String,
    default: null
  },
  wallet: {
    balance: {
      type: Number,
      default: 0
    },
    totalWithdrawn: {
      type: Number,
      default: 0
    }
  },
  isDeleted: {
    type: Boolean,
    default: false,
    index: true
  },
  deletedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Auth flow index: phone+isDeleted is the most frequent query in OTP send and verify
workerSchema.index({ phone: 1, isDeleted: 1 });

module.exports = mongoose.models.Worker || mongoose.model('Worker', workerSchema);
