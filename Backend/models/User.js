const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    sparse: true // Allows multiple null values
  },
  phone: {
    type: String,
    required: [true, 'Please provide a phone number'],
    unique: true,
    trim: true
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user'
  },
  password: {
    type: String,
    select: false
  },
  passcode: {
    type: String,
    select: false
  },
  hasPasscode: {
    type: Boolean,
    default: false
  },
  isEmailVerified: {
    type: Boolean,
    default: false
  },
  isPhoneVerified: {
    type: Boolean,
    default: false
  },
  profilePhoto: {
    type: String,
    default: null
  },
  addresses: [{
    type: {
      type: String, // home, work, other
      default: 'home'
    },
    addressLine1: String,
    addressLine2: String,
    city: String,
    state: String,
    pincode: String,
    landmark: String,
    lat: Number,
    lng: Number,
    isDefault: {
      type: Boolean,
      default: false
    }
  }],
  wallet: {
    balance: {
      type: Number,
      default: 0
    },
    penalty: {
      type: Number,
      default: 0
    },
    // The Razorpay order of a penalty payment in progress (the penalty must be paid before a new booking).
    penaltyOrder: {
      orderId: { type: String, default: '' },
      amount: { type: Number, default: 0 }
    }
  },
  loyaltyPoints: {
    type: Number,
    default: 0,
    min: 0
  },
  plans: {
    isActive: {
      type: Boolean,
      default: false
    },
    name: {
      type: String,
      default: null
    },
    expiry: {
      type: Date,
      default: null
    },
    price: {
      type: Number,
      default: 0
    }
  },
  // App Store review / special accounts: never allowed to pay online (Razorpay). See utils/onlinePaymentGuard.js
  onlinePaymentDisabled: { type: Boolean, default: false },
  isActive: {
    type: Boolean,
    default: true
  },
  // Settings
  settings: {
    notifications: {
      type: Boolean,
      default: true
    },
    language: {
      type: String,
      default: 'en'
    }
  },
  // Statistics
  totalBookings: {
    type: Number,
    default: 0
  },
  completedBookings: {
    type: Number,
    default: 0
  },
  cancelledBookings: {
    type: Number,
    default: 0
  },
  referralCode: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  referredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  referralStatus: {
    type: String,
    enum: ['none', 'pending', 'rewarded'],
    default: 'none',
    index: true
  },

  // FCM Push Notification Tokens
  fcmTokens: {
    type: [String],
    default: []
  },
  fcmTokenMobile: {
    type: [String],
    default: []
  },
  loginSessionId: {
    type: String,
    default: null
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

  /**
   * Customer-support details (Admin > Users / Customers). Everything here is filled by the admin, by
   * hand or through the Excel import; the app itself never writes it. A person added here keeps these
   * details if they later install the app and sign in with the same number, because it is the same record.
   */
  crm: {
    // a second number to try when the main one does not answer
    altPhone: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    // when support should call next
    followUpDate: { type: Date, default: null },
    // Customer Follow-up form: how the last call went, what the agent should do next, and a service
    // the customer asked for that is not in the list
    callOutcome: { type: String, trim: true, maxlength: 40, default: '' },
    nextAction: { type: String, trim: true, maxlength: 500, default: '' },
    otherService: { type: String, trim: true, maxlength: 120, default: '' },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'CrmTag' }],
    priority: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmTag', default: null },
    // where this person came from (Instagram, Referral, ...): one of the admin's own list of sources
    leadSource: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmTag', default: null },
    // which zone this person belongs to, as picked by the admin (app users are matched by address)
    zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null, index: true },
    // 'auto' = set from the app's own GPS permission (overwritten by the next location ping);
    // 'manual' = an admin picked it by hand (Admin > Users, or the Excel import) — never overwritten by GPS.
    zoneSource: { type: String, enum: ['auto', 'manual'], default: 'auto' },
    // what they asked for: categories of the chosen zone...
    serviceRequirements: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    // ...and, inside those, the exact services (Electrician > Fan, Light, Wiring)
    subServiceRequirements: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SubCategory' }],
    // 'app' = signed up themselves, 'admin' = added by hand, 'import' = Excel upload
    source: { type: String, enum: ['app', 'admin', 'import'], default: 'app', index: true },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    // Export tracking ("Latest info" export): exportedAt = when this person last went out in an export; changedAt = when their
    // details last changed (set by the hooks below, or by the Sync button). Changed after the last export = goes in the next
    // "Latest info" export. Never exported = goes in too.
    exportedAt: { type: Date, default: null },
    changedAt: { type: Date, default: null },
    lastContactedAt: { type: Date, default: null },
    lastContactedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    // the IVR number new calls of this person are given by default (a call can still be moved to another)
    ivrAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'IvrNumber', default: null, index: true },
    // 'auto' = set from the GPS zone above (follows the person as they move, e.g. Indore -> Dewas);
    // 'manual' = the Super Admin picked it by hand (Admin > Users > assign IVR) — GPS never overrides that.
    ivrAgentSource: { type: String, enum: ['auto', 'manual'], default: null }
  }
}, {
  timestamps: true
});

// the support lists filter and sort on these
userSchema.index({ 'crm.priority': 1, 'crm.followUpDate': 1 });
userSchema.index({ 'crm.tags': 1 });

// Mark the person as "changed" whenever details that go into the sheet change (not for logins, bookings, wallet...).
const EXPORT_FIELDS = ['altPhone', 'note', 'followUpDate', 'callOutcome', 'nextAction', 'otherService', 'tags', 'priority', 'leadSource', 'zoneId', 'serviceRequirements', 'subServiceRequirements', 'lastContactedAt'];
const EXPORT_TOP = ['name', 'email', 'phone', 'isActive'];
const touchesExport = (u) => {
  if (!u || Array.isArray(u)) return false;
  const keys = [...Object.keys(u.$set || {}), ...Object.keys(u.$unset || {}), ...Object.keys(u.$push || {}), ...Object.keys(u.$pull || {}), ...Object.keys(u.$addToSet || {}), ...Object.keys(u).filter((k) => !k.startsWith('$'))];
  return keys.some((k) => EXPORT_TOP.includes(k) || EXPORT_FIELDS.some((f) => k === `crm.${f}` || k.startsWith(`crm.${f}.`)) || k === 'crm');
};
['updateOne', 'updateMany', 'findOneAndUpdate'].forEach((op) => {
  userSchema.pre(op, function (next) {
    const u = this.getUpdate();
    if (touchesExport(u) && !(u.$set && u.$set['crm.changedAt'])) { u.$set = { ...(u.$set || {}), 'crm.changedAt': new Date() }; }
    next();
  });
});
userSchema.pre('save', function (next) {
  if (this.isNew || EXPORT_TOP.some((k) => this.isModified(k)) || EXPORT_FIELDS.some((f) => this.isModified(`crm.${f}`))) {
    if (!this.crm) this.crm = {};
    this.crm.changedAt = new Date();
  }
  next();
});

// a new person is added to the Google Sheet (if it is connected); queued, never blocks the sign-up
userSchema.post('save', function (doc) {
  if (doc && doc.$locals && doc.$locals.sheetNew) {
    try { require('../services/sheetSyncService').enqueue(doc._id); } catch (e) { /* optional */ }
  }
});
userSchema.pre('save', function (next) { this.$locals = this.$locals || {}; this.$locals.sheetNew = this.isNew; next(); });

// Hash password & passcode before saving
userSchema.pre('save', async function (next) {
  if (this.isModified('password') && this.password) {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }
  if (this.isModified('passcode') && this.passcode) {
    const salt = await bcrypt.genSalt(10);
    this.passcode = await bcrypt.hash(this.passcode, salt);
    this.hasPasscode = true;
  }
  next();
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password) return false;
  return await bcrypt.compare(candidatePassword, this.password);
};

// Compare passcode method
userSchema.methods.comparePasscode = async function (candidatePasscode) {
  if (!this.passcode) return false;
  return await bcrypt.compare(candidatePasscode, this.passcode);
};

module.exports = mongoose.model('User', userSchema);

