const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema({
  type: {
    type: String,
    default: 'global',
    unique: true
  },
  visitedCharges: {
    type: Number,
    default: 0,
    min: 0
  },
  serviceGstPercentage: {
    type: Number,
    default: 18,
    min: 0,
    max: 100
  },
  partsGstPercentage: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  vendorCgstPercentage: {
    type: Number,
    default: 2.5,
    min: 0,
    max: 100
  },
  vendorSgstPercentage: {
    type: Number,
    default: 2.5,
    min: 0,
    max: 100
  },
  // Per-registration-type total GST % actually applied to a vendor's payout (split 50/50 into
  // CGST+SGST at computation time — see commissionService.getVendorTaxPercents). Replaces the
  // old single vendorCgstPercentage/vendorSgstPercentage pair (kept above for backward
  // compatibility / legacy per-service PricingConfig display only) now that tax depends on which
  // vendor (their registration status), not which service they perform.
  vendorTaxRatesByType: {
    unregistered: { type: Number, default: 5, min: 0, max: 100 },
    registered: { type: Number, default: 5, min: 0, max: 100 },
    composite: { type: Number, default: 5, min: 0, max: 100 }
  },
  servicePayoutPercentage: {
    type: Number,
    default: 90, // Vendor gets 90% of service base price
    min: 0,
    max: 100
  },
  partsPayoutPercentage: {
    type: Number,
    default: 100, // Vendor gets 100% of parts base price
    min: 0,
    max: 100
  },
  tdsPercentage: {
    type: Number,
    default: 1, // 1% default TDS u/s 194-O
    min: 0,
    max: 100
  },
  // Two independent TDS rates, each 0 = off:
  //   tdsPercentage            TDS on the vendor's EARNING - withheld on every booking / painting job (after SGST / CGST / commission)
  //   tdsWithdrawalPercentage  TDS on a WITHDRAWAL - withheld from the amount the vendor withdraws
  // Set both and the vendor is charged on both, as the admin asked.
  tdsWithdrawalPercentage: { type: Number, default: 0, min: 0, max: 100 },
  // (older setting, no longer read)
  tdsDeductOn: { type: String, enum: ['booking', 'withdrawal', 'both'], default: 'booking' },
  // Platform's cut of a vendor's withdrawal is the vendor-level commissionRates below (the same
  // rates set at Admin → Commission) — there is no separate "platform fee" on top of it.
  commissionRates: {
    level1: { type: Number, default: 10 },
    level2: { type: Number, default: 15 },
    level3: { type: Number, default: 20 }
  },
  platformFeeRates: {
    level1: { type: Number, default: 0 },
    level2: { type: Number, default: 0 },
    level3: { type: Number, default: 0 }
  },
  vendorCashLimit: {
    type: Number,
    default: 10000,
    min: 0
  },
  // ₹ value of 1 vendor wallet Credit (wallet.credits) — the single conversion rate used
  // everywhere credits are earned (job commission, admin incentives), spent (booking-acceptance
  // fees) or purchased in ₹ (credit packages). Admin-editable so the rate isn't hardcoded across
  // every controller that touches wallet.credits — see walletCreditHelper.js.
  walletCreditValue: {
    type: Number,
    default: 10,
    min: 0.01
  },
  cancellationPenalty: {
    type: Number,
    default: 49,
    min: 0
  },
  maxSearchTime: {
    type: Number,
    default: 5, // 5 minutes default
    min: 1
  },
  waveDuration: {
    type: Number,
    default: 60, // 60 seconds per wave default
    min: 10
  },
  searchRadius: {
    type: Number,
    default: 10, // 10 km default search radius
    min: 1
  },

  // Booking Slot Configuration
  slotsStartTime: {
    type: String,
    default: '09:00 AM'
  },
  slotsEndTime: {
    type: String,
    default: '09:00 PM'
  },
  slotIntervalGap: {
    type: Number,
    default: 30
  },
  // Per-zone booking blackout: every scheduled time slot is shown as booked for the next N
  // calendar days. A missing entry or 0 keeps the zone's normal availability.
  zoneSlotBookingDays: [{
    zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true },
    days: { type: Number, min: 0, max: 90, default: 0 },
    // The exact moment the closure ends: the moment the admin saved + days x 24 h. After it the zone is
    // back to normal on its own. Empty on rules saved before this existed (those keep the old day-count rule).
    blockedUntil: { type: Date, default: null },
    // what the customer reads when this zone's slots are closed; empty = the default wording
    message: { type: String, default: '', maxlength: 300, trim: true }
  }],
  // Razorpay Settings
  razorpayKeyId: {
    type: String,
    default: null
  },
  razorpayKeySecret: {
    type: String,
    default: null
  },
  razorpayWebhookSecret: {
    type: String,
    default: null
  },
  // App Store review mode: while ON, the review account (phone 7879363299) is shown the Kudwa (Gondia) zone's
  // categories and services wherever it really is. Everyone else is unaffected. See utils/reviewerZoneOverride.js
  reviewerKudwaZoneEnabled: {
    type: Boolean,
    default: false
  },
  // Where uploaded images/files are stored: Cloudinary, or this server's uploads folder.
  storageProvider: {
    type: String,
    enum: ['cloudinary', 'local'],
    default: 'local'
  },
  // Cloudinary Settings
  cloudinaryCloudName: {
    type: String,
    default: null
  },
  cloudinaryApiKey: {
    type: String,
    default: null
  },
  cloudinaryApiSecret: {
    type: String,
    default: null
  },
  // Future extensible fields
  currency: {
    type: String,
    default: 'INR'
  },

  // Billing & Invoice Configuration
  companyName: {
    type: String,
    default: 'TodayMyDream'
  },
  companyGSTIN: {
    type: String,
    default: ''
  },
  companyPAN: {
    type: String,
    default: ''
  },
  companyAddress: {
    type: String,
    default: ''
  },
  companyCity: {
    type: String,
    default: ''
  },
  companyState: {
    type: String,
    default: ''
  },
  companyPincode: {
    type: String,
    default: ''
  },
  companyPhone: {
    type: String,
    default: ''
  },
  companyEmail: {
    type: String,
    default: ''
  },
  companyCIN: {
    type: String,
    default: ''
  },
  companyWebsite: {
    type: String,
    default: ''
  },

  // Invoice Settings
  //
  // A completed booking produces TWO tax invoices, and they are different supplies with
  // different SAC codes and different tax rates:
  //   1. the platform's own convenience/platform fee, billed by this company
  //   2. the service itself, billed by the service partner (issued by the platform on their
  //      behalf as an Electronic Commerce Operator, Section 9(5) CGST Act)
  // So each document needs its own SAC code and its own item title — one shared pair would put
  // the wrong classification on one of the two.
  invoicePrefix: {
    type: String,
    default: 'INV'
  },
  partnerInvoicePrefix: {
    type: String,
    default: 'PART'
  },
  // SAC for the service the partner supplies (e.g. 998539).
  sacCode: {
    type: String,
    default: '998599'
  },
  // SAC for the platform's own fee — "other support services" (999799).
  platformSacCode: {
    type: String,
    default: '999799'
  },
  invoiceTitle: {
    type: String,
    default: 'Convenience and Platform Fee'
  },
  partnerInvoiceTitle: {
    type: String,
    default: 'Service Charges'
  },
  // Printed at the top of both invoice pages. Falls back to the bundled app logo when unset.
  companyLogo: {
    type: String,
    default: ''
  },
  // Authorized signature printed on company invoices
  companySignature: {
    type: String,
    default: ''
  },
  currentInvoiceNumber: {
    type: Number,
    default: 0
  },

  // Support Settings
  supportEmail: {
    type: String,
    default: ''
  },
  supportPhone: {
    type: String,
    default: ''
  },
  supportWhatsapp: {
    type: String,
    default: ''
  },
  // Privacy-safe calling. Provider credentials stay in server environment variables;
  // the database only stores the admin-controlled feature switch and public DID details.
  numberMaskingEnabled: {
    type: Boolean,
    default: false
  },
  numberMaskingIvrNumber: {
    type: String,
    default: ''
  },
  numberMaskingIvrId: {
    type: String,
    default: '1479'
  },
  twitterUrl: {
    type: String,
    default: '#'
  },
  instagramUrl: {
    type: String,
    default: '#'
  },
  youtubeUrl: {
    type: String,
    default: '#'
  },
  linkedinUrl: {
    type: String,
    default: '#'
  },
  privacyPolicy: {
    type: String,
    default: 'Your privacy policy content here.'
  },
  termsAndConditions: {
    type: String,
    default: 'Your terms and conditions content here.'
  },
  isOnlinePaymentEnabled: {
    type: Boolean,
    default: true
  },
  isInstantBookingEnabled: {
    type: Boolean,
    default: true
  },
  // When non-empty, Instant booking is offered ONLY in these zones (empty = every zone, as before).
  instantBookingZoneIds: {
    type: [mongoose.Schema.Types.ObjectId],
    default: []
  },
  // Explicit per-zone overrides. If a zone has no override, legacy instantBookingZoneIds
  // allow-list behavior applies (and an empty legacy list means enabled everywhere).
  instantBookingZoneSettings: [{
    zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true },
    isEnabled: { type: Boolean, required: true }
  }],
  policeVerificationDays: {
    type: Number,
    default: 7, // Vendors have 7 days to complete verification by default
    min: 1
  },
  // Guest login reminder shown in the user app
  loginReminderEnabled: { type: Boolean, default: true },
  loginReminderIntervalSeconds: { type: Number, default: 30, min: 5, max: 3600 },
  mcqTimeLimitMinutes: {
    type: Number,
    default: 30, // 30 minutes default for MCQ test
    min: 1
  },
  mcqMinScoreL1: {
    type: Number,
    default: 80, // >= 80% is Level 1
    min: 0,
    max: 100
  },
  mcqMinScoreL2: {
    type: Number,
    default: 50, // >= 50% is Level 2 (passing mark)
    min: 0,
    max: 100
  },
  commissionPercentage: {
    type: Number,
    default: 20, // default 20%
    min: 0,
    max: 100
  },
  loyaltyPointsEarningRate: {
    type: Number,
    default: 1, // 1 point per 100 Rs spent
    min: 0
  },
  loyaltyPointsRedemptionRate: {
    type: Number,
    default: 1, // 1 point = 1 Rs discount
    min: 0
  },
  loyaltyPointsCancellationPenalty: {
    type: Number,
    default: 0, // points deducted on cancellation
    min: 0
  },
  loyaltyPointsFixedCompletionAward: {
    type: Number,
    default: 0, // flat points awarded on completion
    min: 0
  },
  referralRewardReferrer: {
    type: Number,
    default: 100,
    min: 0
  },
  referralRewardReferee: {
    type: Number,
    default: 100,
    min: 0
  },
  maxWalletUsagePercentage: {
    type: Number,
    default: 30,
    min: 0,
    max: 100
  },
  vendorBusyBufferHours: {
    type: Number,
    default: 1, // default 1 hour before scheduled time
    min: 0
  },
  // How long a booking can sit at visited/in_progress/work_done/final_settlement with no update
  // before Vendor.updateWorkStatus stops counting it toward the vendor being "busy" — protects
  // against one abandoned/stuck booking permanently locking a vendor out of new matches.
  vendorStaleJobHours: {
    type: Number,
    default: 4,
    min: 0 // 0 = an in-progress job never keeps a vendor busy (admin choice)
  },
  // How long a vendor has to respond (accept/reject) to a reschedule request before it's
  // auto-treated as a rejection: vendor unassigned, booking re-broadcast to all eligible
  // vendors (including the original one) at the newly requested time.
  rescheduleResponseTimeoutMinutes: {
    type: Number,
    default: 10,
    min: 1
  },
  // How many minutes before a scheduled booking's start time the vendor (and worker, if
  // assigned) gets an automatic reminder notification — push + socket + in-app.
  bookingReminderMinutes: {
    type: Number,
    default: 60,
    min: 1
  },
  instantBookingMarkup: {
    type: Number,
    default: 99, // default 99 Rs extra markup fee
    min: 0
  },
  instantBookingVendorShare: {
    type: Number,
    default: 50, // default 50 Rs goes to the vendor, remaining (e.g. 49 Rs) to admin
    min: 0
  },
  instantBookingWaitTime: {
    type: Number,
    default: 45, // default 45 minutes arrival wait time
    min: 5
  },
  // how many hours from booking-time onwards are treated as "instant"
  instantBookingWindowHours: {
    type: Number,
    default: 4, // slots within the next 4 hours count as instant
    min: 1
  },
  // whether to show estimated arrival time to the user at checkout
  showArrivalTime: {
    type: Boolean,
    default: true
  },
  shopReferralRewardShopOwner: {
    type: Number,
    default: 100,
    min: 0
  },
  shopReferralRewardVendor: {
    type: Number,
    default: 50,
    min: 0
  },
  shopReferralQrCodeUrl: {
    type: String,
    default: null
  },
  // Painting Consultation Rates Settings (Dynamic configs for quote calculations)
  paintingRates: {
    consultationFee: { type: Number, default: 0 },
    consultationDuration: { type: String, default: '45 - 60 Minutes physical survey' },
    utilities: {
      doors: {
        enamelRate: { type: Number, default: 120 },
        addlRate: { type: Number, default: 80 }
      },
      grills: {
        enamelRate: { type: Number, default: 90 },
        addlRate: { type: Number, default: 60 }
      },
      windows: {
        enamelRate: { type: Number, default: 100 },
        addlRate: { type: Number, default: 70 }
      },
      panels: {
        enamelRate: { type: Number, default: 150 },
        addlRate: { type: Number, default: 100 }
      }
    },
    additionalServices: {
      waterproofing: { rate: { type: Number, default: 15 } },
      pop_repair: { rate: { type: Number, default: 22 } },
      wallpaper_removal: { rate: { type: Number, default: 500 } },
      texture_painting: { rate: { type: Number, default: 800 } },
      deep_cleaning: { rate: { type: Number, default: 350 } },
      putty_work: { rate: { type: Number, default: 12 } },
      enamel_painting: { rate: { type: Number, default: 30 } }
    },
    brands: [{
      name: { type: String, required: true },
      standardRate: { type: Number, default: 12 },
      premiumRate: { type: Number, default: 18 },
      luxuryRate: { type: Number, default: 25 }
    }],
    wallBaseRate: { type: Number, default: 10 },
    // Dynamic area/dimension-based pricing range configurations
    sqftRanges: [{
      minSqft: { type: Number, required: true },
      maxSqft: { type: Number, required: true },
      rateMultiplier: { type: Number, default: 1.0 } // Multiplier or adjustments for large/small areas
    }],
    doorSizeRates: [{
      minSqft: { type: Number, required: true },
      maxSqft: { type: Number, required: true },
      price: { type: Number, required: true }
    }],
    windowSizeRates: [{
      minSqft: { type: Number, required: true },
      maxSqft: { type: Number, required: true },
      price: { type: Number, required: true }
    }],
    // Dynamic user-side room layouts configurations
    propertyLayouts: [{
      id: { type: String, required: true }, // e.g. 1BHK, 2BHK, Villa
      name: { type: String, required: true },
      tag: { type: String, default: '' },
      imageUrl: { type: String, default: '' },
      details: [{ type: String }] // e.g. ["1 Bedroom", "1 Kitchen"]
    }],
    // Painting landing page content configuration (admin-editable)
    paintingPageConfig: {
      isEnabled: { type: Boolean, default: true },
      badgeText: { type: String, default: '' },        // Hero badge chip text
      heroTitle: { type: String, default: '' },        // H1 headline
      heroSubtitle: { type: String, default: '' },     // Paragraph below H1
      heroImage: { type: String, default: '' },        // Hero photo on the painting page
      layoutsTitle: { type: String, default: '' },     // Heading above the property packages
      layoutsSubtitle: { type: String, default: '' },  // Text under that heading
      metaTitle: { type: String, default: '' },        // SEO meta title
      metaDescription: { type: String, default: '' },  // SEO meta description
      featureCards: [{                                  // Mini highlight cards in hero banner
        icon: { type: String, default: 'home_repair_service' },  // Material icon name
        title: { type: String, default: '' },
        description: { type: String, default: '' }
      }],
      inclusions: [{ type: String }],                  // What's included in consultation
      workflowSteps: [{                                 // How it works steps
        title: { type: String },
        description: { type: String }
      }],
      valueProps: [{                                    // USP / value proposition cards
        icon: { type: String, default: 'check_circle' },
        title: { type: String },
        description: { type: String }
      }],
      supportSection: {                                 // Bottom support CTA block
        title: { type: String, default: '' },
        description: { type: String, default: '' },
        buttonLabel: { type: String, default: '' }
      },
      // Details page specific custom texts
      detailsBadgeText: { type: String, default: 'Free Consultation' },
      overviewTitle: { type: String, default: 'Property Overview' },
      howItWorksTitle: { type: String, default: 'How It Works' },
      whyChooseTitle: { type: String, default: 'Why Choose Doormeets Painting' },
      inclusionsTitle: { type: String, default: "What's Included in Consultation" },
      infoNoteText: { type: String, default: 'Final pricing is calculated after measuring the actual paintable area and understanding your requirements.' },
      bottomBarTitle: { type: String, default: 'Free Site Inspection' },
      bottomBarSubtitle: { type: String, default: 'Book a consultation today and receive a personalized quotation.' },
      bottomBarButtonLabel: { type: String, default: 'Confirm & Book Consultation' }
    }
  },
  aboutPageConfig: {
    title: { type: String, default: 'Welcome to Doormeets' },
    subtitle: { type: String, default: 'Your trusted partner for premium home and personal care services.' },
    happyCustomers: { type: String, default: '10K+' },
    servicePartners: { type: String, default: '500+' },
    appRating: { type: String, default: '4.8' },
    mission: { type: String, default: 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.' },
    logoUrl: { type: String, default: '' },
    features: {
      type: [{
        title: String,
        description: String,
        iconName: String
      }],
      default: [
        { title: 'Expert Providers', description: 'Verified professionals for all your needs', iconName: 'FiUsers' },
        { title: 'Safe & Secure', description: 'Your safety is our top priority', iconName: 'FiShield' },
        { title: 'On-Time Service', description: 'Punctual delivery at your convenience', iconName: 'FiClock' },
        { title: 'Quality Assured', description: 'Service with 100% satisfaction guarantee', iconName: 'FiAward' }
      ]
    },
    steps: {
      type: [{
        title: String,
        desc: String,
        iconName: String
      }],
      default: [
        { title: 'Book Details', desc: 'Select service & schedule time', iconName: 'FiSmartphone' },
        { title: 'Get Matched', desc: 'We assign a top-rated pro', iconName: 'FiUsers' },
        { title: 'Relax', desc: 'Enjoy high-quality service', iconName: 'FiSmile' }
      ]
    }
  },
  levelConfig: {
    L3: {
      badge: { type: String, default: 'Bronze Partner' },
      // Uploaded badge image URL — when set, the vendor-facing badge shows this image instead of
      // the plain color-tinted text chip. `color` still drives the level's broader page theming
      // (backgrounds/borders on MyLevel etc.), just no longer doubles as "the badge's color".
      badgeImage: { type: String, default: '' },
      name: { type: String, default: 'Level 3 (Beginner)' },
      color: { type: String, default: '#D97706' },
      desc: { type: String, default: 'You are currently on Level 3. Complete more jobs and maintain high ratings to upgrade your level.' },
      customSteps: {
        type: [String],
        default: [
          'Complete at least 15 customer bookings',
          'Maintain minimum 4.2 customer rating',
          'Achieve 85%+ booking completion rate'
        ]
      },
      targetJobs: { type: Number, default: 15 },
      targetRating: { type: Number, default: 4.2 },
      targetCompletionRate: { type: Number, default: 85 }
    },
    L2: {
      badge: { type: String, default: 'Silver Partner' },
      badgeImage: { type: String, default: '' },
      name: { type: String, default: 'Level 2 (Professional)' },
      color: { type: String, default: '#0D9488' },
      desc: { type: String, default: 'Great job! You are a Level 2 partner. Keep providing excellent service to climb to the top Level 1.' },
      customSteps: {
        type: [String],
        default: [
          'Complete at least 50 customer bookings',
          'Maintain minimum 4.7 customer rating',
          'Achieve 92%+ booking completion rate'
        ]
      },
      targetJobs: { type: Number, default: 50 },
      targetRating: { type: Number, default: 4.7 },
      targetCompletionRate: { type: Number, default: 92 }
    },
    L1: {
      badge: { type: String, default: 'Gold Elite Partner' },
      badgeImage: { type: String, default: '' },
      name: { type: String, default: 'Level 1 (Expert)' },
      color: { type: String, default: '#EAB308' },
      desc: { type: String, default: 'Congratulations! You are a Level 1 Elite partner. You receive the highest preference in matching and premium job bookings.' },
      customSteps: {
        type: [String],
        default: [
          'Complete at least 10 bookings every month',
          'Maintain 4.7+ customer rating',
          'Zero safety violations or major complaints'
        ]
      },
      targetJobs: { type: Number, default: 10 },
      targetRating: { type: Number, default: 4.7 },
      maintenanceDesc: { type: String, default: 'Complete at least 10 bookings every month' },
      violationDesc: { type: String, default: 'Zero safety violations or major complaints' }
    }
  },
  cancellationPageConfig: {
    freeCancellationTitle: { type: String, default: 'Free Cancellation' },
    freeCancellationDesc: { type: String, default: 'Until professional is assigned' },
    lateFeeTitle: { type: String, default: 'Late Fee' },
    lateFeeDesc: { type: String, default: 'If cancelled after assignment' },
    stage1Title: { type: String, default: 'Before Journey Start' },
    stage1Desc: { type: String, default: 'Any time before professional starts travel' },
    stage1RefundText: { type: String, default: 'Full Refund • No Fee' },
    stage2Title: { type: String, default: 'Journey Started' },
    stage2Desc: { type: String, default: 'When professional is on the way' },
    stage2RefundText: { type: String, default: '₹{penalty} Cancellation Penalty Applies' },
    stage3Title: { type: String, default: 'Professional Arrived' },
    stage3Desc: { type: String, default: 'When professional reaches your location' },
    stage3RefundText: { type: String, default: '₹{visitingCharges} Visiting Charges Apply' },
    whyChargeTitle: { type: String, default: 'Why do we charge a fee?' },
    whyChargeSubtitle: { type: String, default: 'To support our professionals time & effort' },
    whyChargeDetails: { type: String, default: 'Our service partners reserve their time exclusively for your booking and may travel significant distances. The cancellation fee compensates them for their lost time and travel expenses if a confirmed booking is cancelled last minute.' },
    rescheduleTitle: { type: String, default: 'Need to change plans?' },
    rescheduleDesc: { type: String, default: 'Instead of cancelling, you can reschedule your booking for free up to 2 hours before the service time.' },
    rescheduleButtonLabel: { type: String, default: 'Go Back to Booking' },
    checkoutNoteTitle: { type: String, default: 'Note' },
    checkoutNoteDesc: { type: String, default: 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.' },
    showCheckoutPolicy: { type: Boolean, default: false },
    checkoutPolicyTitle: { type: String, default: 'Cancellation policy' },
    checkoutPolicyText: { type: String, default: '' },
    checkoutPolicyShowLink: { type: Boolean, default: true }
  },
  userPlanPageConfig: {
    bgImageUrl: { type: String, default: '/assets/subscription-hero.jpg' },
    brandName: { type: String, default: 'Doormeets' },
    title: { type: String, default: 'Premium Membership Plans' },
    subtitle: { type: String, default: 'Unlock exclusive savings and free doorstep services.' },
    bulletPoints: {
      type: [String],
      default: [
        'Access to all premium categories and services',
        'Priority booking with top-rated professionals',
        'Zero visiting charges or platform fees',
        'Exclusive promotions and discounts'
      ]
    },
    buttonText: { type: String, default: 'Subscribe Now' },
    termsText: { type: String, default: 'By continuing, you agree to our Terms of Service and Privacy Policy.' },
    restoreText: { type: String, default: 'Restore' }
  }
}, { timestamps: true });

// A changed Storage setting (cloudinary <-> local) must apply to the very next upload.
settingsSchema.post('save', () => {
  try { require('../services/storageService').invalidateProviderCache(); } catch (e) { /* storage service not loaded yet */ }
  try { require('../utils/reviewerZoneOverride').invalidateCache(); } catch (e) { /* not loaded yet */ }
});

module.exports = mongoose.model('Settings', settingsSchema);
