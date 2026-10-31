const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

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
  callMaskingAgentId: { type: String, trim: true, default: '' },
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
  },
  // Quick-login PIN — mirrors Vendor.js's passcode/hasPasscode pair exactly, so a worker can set
  // a 4-digit passcode from their own Profile and log in with phone+passcode instead of OTP
  // every time, same as a vendor already can.
  passcode: {
    type: String,
    select: false
  },
  hasPasscode: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Auth flow index: phone+isDeleted is the most frequent query in OTP send and verify
workerSchema.index({ phone: 1, isDeleted: 1 });

// Hash passcode before saving — mirrors Vendor.js's own pre-save hook.
workerSchema.pre('save', async function (next) {
  if (this.isModified('passcode') && this.passcode) {
    const salt = await bcrypt.genSalt(10);
    this.passcode = await bcrypt.hash(this.passcode, salt);
    this.hasPasscode = true;
  }
  next();
});

// Compare passcode method — mirrors Vendor.js's own method.
workerSchema.methods.comparePasscode = async function (candidatePasscode) {
  if (!this.passcode) return false;
  return await bcrypt.compare(candidatePasscode, this.passcode);
};

module.exports = mongoose.models.Worker || mongoose.model('Worker', workerSchema);
