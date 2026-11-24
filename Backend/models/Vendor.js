const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { VENDOR_STATUS } = require('../utils/constants');

const vendorSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    sparse: true // sparse allows multiple null/undefined values without triggering unique constraint
  },
  phone: {
    type: String,
    required: [true, 'Please provide a phone number'],
    unique: true,
    trim: true
  },
  // Optional BulkSMSPlans member/agent id. The phone is still sent as a fallback for providers
  // that resolve registered agents by mobile number.
  callMaskingAgentId: { type: String, trim: true, default: '' },
  // Optional second contact number given at registration. Not OTP-verified, and must never equal
  // the primary `phone` (enforced at registration).
  alternatePhone: {
    type: String,
    trim: true,
    default: null
  },
  // ── Partner registration (the step-by-step signup) ──
  workType: { type: String, enum: ['individual', 'team', null], default: null },
  experienceRange: { type: String, enum: ['lt1', '1-2', '3-4', '5+', '5-7', '7-9', '10-15', null], default: null },
  // optional photo / certificate that backs up the experience
  experienceProof: { type: String, default: null },
  // free text the partner writes about their work
  workDescription: { type: String, trim: true, default: '' },
  // the city they registered in, and the zones they asked for there: the zones only become
  // `zoneIds` (the ones they may really work in) when admin approves the application
  registrationCityId: { type: mongoose.Schema.Types.ObjectId, ref: 'City', default: null },
  requestedZoneIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],
  // which identity document they gave: Aadhaar (the `aadhar` block) or Voter ID
  idProofType: { type: String, enum: ['aadhar', 'voter'], default: 'aadhar' },
  voterId: {
    number: { type: String, trim: true, uppercase: true },
    document: { type: String },
    backDocument: { type: String }
  },
  // optional, for payouts
  bankDetails: {
    accountHolderName: { type: String, trim: true },
    accountNumber: { type: String, trim: true },
    ifsc: { type: String, trim: true, uppercase: true },
    bankName: { type: String, trim: true },
    upiId: { type: String, trim: true }
  },
  // set when the partner presses Submit on the last page of the registration
  registration: {
    completedAt: { type: Date, default: null },
    consentAcceptedAt: { type: Date, default: null },
    consentVersion: { type: Number, default: null }
  },
  // Vendor-side privacy policy consent (see VendorPrivacyPolicy). `version` is the policy version
  // the vendor agreed to.
  privacyPolicyAcceptance: {
    version: { type: Number, default: null },
    acceptedAt: { type: Date, default: null }
  },
  role: {
    type: String,
    enum: ['vendor'],
    default: 'vendor'
  },
  level: {
    type: Number,
    enum: [1, 2, 3],
    default: 3
  },
  currentLevel: {
    type: String,
    enum: ['L1', 'L2', 'L3'],
    default: 'L3'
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
  // Disciplinary strikes can only be issued through the protected admin endpoint. Keeping the
  // history (instead of only a counter) lets the vendor see why and when each strike was added.
  strikes: [{
    reason: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500
    },
    issuedAt: {
      type: Date,
      default: Date.now
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true
    }
  }],
  businessName: {
    type: String,
    trim: true
  },
  // Admin-managed static UPI QR shown to the customer at Work Done.
  paymentQrCode: {
    type: String,
    default: null
  },
  experience: {
    type: Number,
    default: 0
  },
  service: {
    type: [String], // Changed to array for multiple categories
    default: [],
    // required: [true, 'Please provide at least one service category'] 
  },
  professions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Profession'
  }],
  categories: {
    type: [String],
    default: []
  },
  subCategories: {
    type: [String],
    default: []
  },
  brands: {
    type: [String],
    default: []
  },
  isConsultant: {
    type: Boolean,
    default: false
  },
  skills: {
    type: [String],
    default: []
  },
  subscription: {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      default: null
    },
    startDate: {
      type: Date,
      default: null
    },
    endDate: {
      type: Date,
      default: null
    },
    status: {
      type: String,
      enum: ['active', 'expired', 'inactive'],
      default: 'inactive'
    }
  },
  isSubscriptionActive: {
    type: Boolean,
    default: false
  },
  aadhar: {
    name: {
      type: String,
      trim: true
    },
    number: {
      type: String,
      trim: true
    },
    document: {
      type: String // Cloudinary URL (Front Side)
    },
    backDocument: {
      type: String // Cloudinary URL (Back Side)
    }
  },
  pan: {
    number: {
      type: String,
      trim: true,
      uppercase: true
    },
    document: {
      type: String // Cloudinary URL
    }
  },
  /**
   * The partner's own GSTIN, printed as "Business GSTIN" on the partner tax invoice the platform
   * raises on their behalf. Optional: partners below the registration threshold genuinely have
   * none, and the invoice leaves the field blank in that case rather than inventing one.
   */
  gstin: {
    type: String,
    trim: true,
    uppercase: true,
    default: null
  },
  // GST registration certificate — uploaded at signup only when the vendor checks "I am GST
  // Registered"; stays null for unregistered/composite vendors.
  gstCertificate: {
    type: String,
    default: null
  },
  // Drives which of Settings.vendorTaxRatesByType applies to this vendor's own SGST/CGST
  // liability (see commissionService.getVendorTaxPercents) — set by the vendor's own checkbox
  // choice at registration, and overridable by admin afterwards from All Vendors.
  vendorType: {
    type: String,
    enum: ['unregistered', 'registered', 'composite'],
    default: 'unregistered'
  },
  // 4 generic, optional document slots — collected on VerificationPage at signup, or later from
  // EditProfile if a vendor skipped them.
  otherDocuments: {
    doc1: { type: String, default: null },
    doc2: { type: String, default: null },
    doc3: { type: String, default: null },
    doc4: { type: String, default: null }
  },
  policeVerification: {
    status: {
      type: String,
      enum: ['pending', 'submitted', 'approved', 'rejected'],
      default: 'pending'
    },
    documentUrl: {
      type: String, // Cloudinary URL
      default: null
    },
    submittedAt: {
      type: Date,
      default: null
    },
    rejectionReason: {
      type: String,
      default: null
    },
    dueDate: {
      type: Date,
      default: null
    },
    method: {
      type: String,
      enum: ['self', 'admin'],
      default: 'self'
    },
    isGracePeriodActive: {
      type: Boolean,
      default: true
    }
  },
  approvalStatus: {
    type: String,
    enum: Object.values(VENDOR_STATUS),
    default: VENDOR_STATUS.PENDING
  },
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null
  },
  zoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone'
  }],
  zoneLocations: [{
    zoneId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      required: true
    },
    lat: {
      type: Number,
      required: true
    },
    lng: {
      type: Number,
      required: true
    },
    address: {
      type: String,
      default: ''
    }
  }],
  approvalDate: {
    type: Date
  },
  rejectedReason: {
    type: String
  },

  profilePhoto: {
    type: String,
    default: null
  },
  address: {
    fullAddress: String,
    addressLine1: String,
    addressLine2: String,
    city: String,
    state: String,
    pincode: String,
    landmark: String,
    lat: {
      type: Number,
      default: null
    },
    lng: {
      type: Number,
      default: null
    }
  },
  wallet: {
    credits: {
      type: Number,
      default: 0 // New Credits System (1 Credit = Rs 10)
    },
    // Lead-acceptance fees currently held against accepted, not-yet-finished bookings (Credits).
    // Already taken out of `credits`; handed back on work done — see services/leadFeeHoldService.js.
    frozenCredits: {
      type: Number,
      default: 0
    },
    dues: {
      type: Number,
      default: 0 // Amount owed TO admin (from cash collection)
    },
    earnings: {
      type: Number,
      default: 0 // Amount owed BY admin (net income from jobs)
    },
    incentives: {
      type: Number,
      default: 0 // Financial incentives/promos awarded by admin
    },
    totalCashCollected: {
      type: Number,
      default: 0
    },
    totalWithdrawn: {
      type: Number,
      default: 0
    },
    totalSettled: {
      type: Number,
      default: 0
    },
    cashLimit: {
      type: Number,
      default: 10000
    },
    isBlocked: {
      type: Boolean,
      default: false
    },
    blockedAt: {
      type: Date,
      default: null
    },
    blockReason: {
      type: String,
      default: null
    }
  },
  // Added atomically with a revisit wallet credit so retries cannot pay twice.
  revisitPayoutBookingIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Booking' }],
  // App Store review / special accounts: never allowed to pay online (Razorpay). See utils/onlinePaymentGuard.js
  onlinePaymentDisabled: { type: Boolean, default: false },
  isActive: {
    type: Boolean,
    default: true
  },
  isPhoneVerified: {
    type: Boolean,
    default: false
  },
  isEmailVerified: {
    type: Boolean,
    default: false
  },
  // Settings
  settings: {
    notifications: {
      type: Boolean,
      default: true
    },
    soundAlerts: {
      type: Boolean,
      default: true
    },
    language: {
      type: String,
      default: 'en'
    },
    serviceRange: {
      type: Number,
      default: 10, // Default 10km service range for the vendor
      min: 1
    }
  },
  // Real-time Location
  location: {
    lat: Number,
    lng: Number,
    updatedAt: Date
  },
  // GeoJSON Location for 2dsphere indexing (fast geo queries)
  geoLocation: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], default: [0, 0] } // [lng, lat]
  },
  // Real-time Online Status
  isOnline: {
    type: Boolean,
    default: false,
    index: true
  },
  workStatus: {
    type: String,
    enum: ["available", "busy"],
    default: "available",
    index: true
  },
  lastSeenAt: {
    type: Date,
    default: null
  },
  currentSocketId: {
    type: String,
    default: null
  },
  // Availability Status
  availability: {
    type: String,
    enum: ['AVAILABLE', 'BUSY', 'ON_JOB', 'OFFLINE'],
    default: 'OFFLINE',
    index: true
  },
  reservedFrom: {
    type: Date,
    default: null
  },
  reservedBookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking',
    default: null
  },
  availabilityStatus: {
    type: String,
    enum: ['ONLINE', 'RESERVED', 'BUSY', 'OFFLINE'],
    default: 'OFFLINE',
    index: true
  },
  // Rating & Stats
  rating: {
    type: Number,
    default: 0,
    min: 0,
    max: 5
  },
  totalJobs: {
    type: Number,
    default: 0
  },
  completedJobs: {
    type: Number,
    default: 0
  },
  cancelledJobs: {
    type: Number,
    default: 0
  },
  totalReviews: {
    type: Number,
    default: 0
  },
  // Business Hours
  businessHours: {
    monday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    tuesday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    wednesday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    thursday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    friday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    saturday: { open: String, close: String, isOpen: { type: Boolean, default: true } },
    sunday: { open: String, close: String, isOpen: { type: Boolean, default: false } }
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
  performanceScore: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  level: {
    type: Number,
    enum: [1, 2, 3],
    default: 3
  },
  commissionRate: {
    type: Number,
    default: 15 // Default 15%
  },

  // ─────────────────────────────────────────────────
  // TRAINING & CERTIFICATION SYSTEM
  // ─────────────────────────────────────────────────
  training: {
    status: {
      type: String,
      enum: ['not_started', 'in_progress', 'completed', 'failed'],
      default: 'not_started'
    },
    assignedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    attemptCount: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    // Cooldown: vendor must wait before retaking (24h after fail)
    nextAttemptAllowedAt: { type: Date, default: null }
  },
  // Assigned level after training test (L1=80%+, L2=50-79%, L3=<50%)
  currentLevel: {
    type: String,
    enum: ['L1', 'L2', 'L3'],
    default: null
  },
  trainingScore: {
    type: Number,
    default: null,
    min: 0,
    max: 100
  },
  // Admin can freeze vendor (blocks all activity)
  isFrozen: {
    type: Boolean,
    default: false
  },
  freezeReason: {
    type: String,
    default: null
  },
  activeOfflineRequestId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'VendorOfflineRequest',
    default: null
  },
  // Trust score (starts at 100, decreases with complaints/cancellations)
  trustScore: {
    type: Number,
    default: 100,
    min: 0,
    max: 100
  },
  referralCode: {
    type: String,
    unique: true,
    sparse: true
  },
  referredByShopOwner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ShopOwner',
    default: null
  },
  referralRewardProcessed: {
    type: Boolean,
    default: false
  },
  referredByVendor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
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
  }
}, {
  timestamps: true
});

// Indexes for faster queries
// Customer-support details (Admin > Vendor Management > Signup Vendors / Active Vendors). Filled by
// the admin, never by the vendor's own app. A vendor's zone and services already live on the vendor
// (zoneIds, categories), so only what support adds is kept here.
vendorSchema.add({
  crm: {
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    // when support should ring them next
    followUpDate: { type: Date, default: null },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'CrmTag' }],
    priority: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmTag', default: null },
    lastContactedAt: { type: Date, default: null },
    lastContactedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    // the IVR number new calls of this vendor are given by default (a call can still be moved to another)
    ivrAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'IvrNumber', default: null, index: true }
  }
});
vendorSchema.index({ 'crm.priority': 1, 'crm.followUpDate': 1 });
vendorSchema.index({ 'crm.tags': 1 });
vendorSchema.index({ approvalStatus: 1 });
vendorSchema.index({ 'wallet.earnings': -1 });
vendorSchema.index({ geoLocation: '2dsphere' }); // Fast geo queries
vendorSchema.index({ isOnline: 1, availability: 1, approvalStatus: 1 }); // Compound index for vendor search
vendorSchema.index({ phone: 1, isDeleted: 1 }); // Auth flow: most frequent query pattern

// a new vendor, or one whose approval status / basic details change, is queued for the Google Sheet "Vendors" tab (if connected)
vendorSchema.pre('save', function (next) { this.$locals = this.$locals || {}; this.$locals.sheetSync = this.isNew || this.isModified('approvalStatus') || this.isModified('registration.completedAt') || this.isModified('name') || this.isModified('businessName') || this.isModified('email'); next(); });
vendorSchema.post('save', function (doc) {
  if (doc && doc.$locals && doc.$locals.sheetSync) {
    try { require('../services/sheetSyncService').enqueueVendor(doc._id); } catch (e) { /* optional */ }
  }
});

// Hash password before saving
vendorSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

/**
 * Keep the legacy single `zoneId` consistent with the admin's `zoneIds` assignment.
 *
 * `zoneIds` is what an admin sets in Edit Vendor Settings and is the source of truth for which
 * zones a vendor may serve. `zoneId` is the older single field, still read by list screens and
 * by legacy vendors that have no assignment — and it used to be silently overwritten by the
 * vendor's own address screen with whatever zone their GPS fell in. That left assignment and
 * legacy field disagreeing (assigned Indore, zoneId Dewas) and the vendor kept receiving the
 * removed zone's bookings.
 *
 * Rule: when an assignment exists, `zoneId` must be one of the assigned zones. Anything else is
 * stale and gets pulled back to the primary assigned zone. Vendors with no assignment are left
 * alone, so their address-derived zone still works.
 */
vendorSchema.pre('save', async function (next) {
  // If otherDocuments was stored as a legacy array in DB, convert to object
  if (Array.isArray(this.otherDocuments)) {
    const arr = this.otherDocuments;
    this.otherDocuments = {
      doc1: arr[0] || null,
      doc2: arr[1] || null,
      doc3: arr[2] || null,
      doc4: arr[3] || null
    };
    if (this._id) {
      try {
        await this.constructor.collection.updateOne(
          { _id: this._id, otherDocuments: { $type: 'array' } },
          { $set: { otherDocuments: this.otherDocuments } }
        );
      } catch (e) {}
    }
    this.markModified('otherDocuments');
  }

  if (Array.isArray(this.zoneIds) && this.zoneIds.length > 0) {
    const assigned = this.zoneIds.map(z => String(z && z._id ? z._id : z));
    if (!this.zoneId || !assigned.includes(String(this.zoneId))) {
      this.zoneId = this.zoneIds[0];
    }
  }
  if (typeof next === 'function') next();
});

// Compare password method
vendorSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};


// Static method to update workload status based on active self jobs
vendorSchema.statics.updateWorkStatus = async function (vendorId) {
  if (!vendorId) return;
  const Booking = mongoose.model('Booking');
  const Settings = mongoose.model('Settings');
  
  // Find all active bookings. 'awaiting_next_visit' (a multi-visit booking between visits — see
  // resetBookingForNextVisit in visitLifecycleService.js) is included alongside the single-visit
  // statuses so its upcoming visit gets the SAME pre-buffer protection a regular 'confirmed'
  // booking already gets below — without it, a multi-visit booking's next visit had NO advance
  // busy window at all, so a different customer could book straight over it right up until the
  // vendor physically tapped "Start Journey" that day.
  const activeJobs = await Booking.find({
    vendorId: vendorId,
    status: { $in: ['accepted', 'assigned', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed', 'awaiting_next_visit'] },
    // Image-based (consultant) job whose final bill was sent: the vendor's part is done, so it no
    // longer keeps them busy (collecting cash / customer payment can happen while they take new work).
    'consultantRecommendation.submittedAt': null
  });

  const globalSettings = await Settings.findOne({ type: 'global' }).lean();
  const busyBufferHours = (globalSettings && globalSettings.vendorBusyBufferHours !== undefined)
    ? globalSettings.vendorBusyBufferHours
    : 1;
  // A booking legitimately sitting at "visited"/"in_progress"/"work_done"/"final_settlement"
  // should resolve within minutes (finish the job, collect payment) — not hours. But
  // availability: 'AVAILABLE' is a hard requirement in locationService._buildVendorQuery, so a
  // SINGLE booking that never got closed out (customer never entered the OTP, app closed
  // mid-flow, a multi-visit intermediate visit left waiting on "Collect Payment" — see
  // markIntermediateVisitWorkDone in visitLifecycleService.js) permanently locked that vendor
  // out of every future booking match, even while genuinely online and free. Past this many
  // hours with no update, treat it as abandoned rather than still in progress.
  const staleJobHours = (globalSettings && globalSettings.vendorStaleJobHours !== undefined)
    ? globalSettings.vendorStaleJobHours
    : 4;
  const staleJobMs = staleJobHours * 60 * 60 * 1000;

  let isBusy = false;
  const now = new Date();

  for (const job of activeJobs) {
    const status = job.status?.toLowerCase();

    // 1. If currently working on site, busy — unless the booking has been sitting untouched
    // longer than the stale threshold, in which case it's treated as abandoned, not active.
    if (['visited', 'in_progress', 'work_done', 'final_settlement'].includes(status)) {
      const lastUpdated = job.updatedAt ? new Date(job.updatedAt).getTime() : 0;
      const isStale = lastUpdated > 0 && (now.getTime() - lastUpdated) > staleJobMs;
      // Only treat as busy if this was a self job (vendor doing it themselves)
      // If it was assigned to a worker, the vendor is not busy.
      if (job.isSelfJob && !isStale) {
        isBusy = true;
        break;
      }
    }

    // 2. If scheduled, only busy starting dynamic buffer hours before scheduled time
    if (['accepted', 'assigned', 'confirmed'].includes(status)) {
      if (job.isSelfJob) {
        // Shared resolver — the local parser turned an instant booking's "Now" into midnight,
        // so a vendor on an instant job was evaluated against the wrong time entirely.
        const { resolveWindow } = require('../services/slotAvailabilityService');
        const scheduledStart = resolveWindow(job.scheduledDate, job.timeSlot, job.scheduledTime).start;
        const busyBufferMs = busyBufferHours * 60 * 60 * 1000;
        const bufferBeforeStart = new Date(scheduledStart.getTime() - busyBufferMs);

        if (now >= bufferBeforeStart) {
          isBusy = true;
          break;
        }
      }
    }

    // 3. Multi-visit booking between visits: apply the same pre-buffer, but against the NEXT
    // visit's own scheduledDate (BookingVisit) — job.scheduledDate is frozen at visit 1's date
    // and never advances, so it cannot be used here the way it is for a plain 'confirmed' job.
    if (status === 'awaiting_next_visit' && job.isSelfJob) {
      try {
        const BookingVisit = mongoose.model('BookingVisit');
        const nextVisit = await BookingVisit.findOne({
          bookingId: job._id,
          visitNumber: Number(job.currentVisitNumber) || 1
        }).select('scheduledDate').lean();

        if (nextVisit?.scheduledDate) {
          const busyBufferMs = busyBufferHours * 60 * 60 * 1000;
          const bufferBeforeStart = new Date(new Date(nextVisit.scheduledDate).getTime() - busyBufferMs);
          if (now >= bufferBeforeStart) {
            isBusy = true;
            break;
          }
        }
      } catch (visitErr) {
        console.error('[Vendor.updateWorkStatus] Failed to load next visit date:', visitErr);
      }
    }
  }

  // Check if vendor has online/free workers if vendor themselves is busy
  if (isBusy) {
    try {
      const Worker = mongoose.model('Worker');
      // Find all workers registered under this vendor who are online
      const onlineWorkers = await Worker.find({
        vendorId: vendorId,
        status: 'ONLINE'
      }).select('_id');

      if (onlineWorkers.length > 0) {
        // Check if any of these online workers do NOT have an active job
        const workerIds = onlineWorkers.map(w => w._id);
        const activeWorkerJobs = await Booking.find({
          workerId: { $in: workerIds },
          status: { $in: ['accepted', 'assigned', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed'] },
          'consultantRecommendation.submittedAt': null
        }).select('workerId');

        const busyWorkerIds = new Set(activeWorkerJobs.map(job => job.workerId?.toString()));
        const freeWorkerExists = onlineWorkers.some(w => !busyWorkerIds.has(w._id.toString()));

        if (freeWorkerExists) {
          // If a free worker exists, the vendor is NOT busy overall!
          isBusy = false;
        }
      }
    } catch (workerErr) {
      console.error('[Vendor.updateWorkStatus] Failed to evaluate worker availability:', workerErr);
    }
  }

  const vendor = await this.findById(vendorId).select('isOnline');
  const isOnline = vendor ? vendor.isOnline : false;

  const newStatus = isBusy ? 'busy' : 'available';
  const newAvailability = isBusy ? 'ON_JOB' : (isOnline ? 'AVAILABLE' : 'OFFLINE');
  const availabilityStatus = isBusy ? 'BUSY' : (isOnline ? 'ONLINE' : 'OFFLINE');

  const updateFields = {
    workStatus: newStatus,
    availability: newAvailability
  };

  // If no busy jobs, clean up reservation fields and reset availabilityStatus
  if (!isBusy) {
    updateFields.availabilityStatus = availabilityStatus;
    updateFields.reservedFrom = null;
    updateFields.reservedBookingId = null;
  } else {
    updateFields.availabilityStatus = 'BUSY';
  }

  await this.findByIdAndUpdate(vendorId, { $set: updateFields });
  return newStatus;
};

// Hash password & passcode before saving
vendorSchema.pre('save', async function (next) {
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

// Compare passcode method
vendorSchema.methods.comparePasscode = async function (candidatePasscode) {
  if (!this.passcode) return false;
  return await bcrypt.compare(candidatePasscode, this.passcode);
};

module.exports = mongoose.model('Vendor', vendorSchema);
