const mongoose = require('mongoose');

/**
 * The painting WORK, after the customer has accepted a quotation.
 *
 * The survey vendor's part ends when the customer accepts their quotation. From there the job runs
 * here:
 *
 *   AWAITING_APPROVAL  customer accepted (and gave an expected start date) — admin reviews the quote
 *   ADVANCE_PENDING    admin set the advance; the customer pays it in the app
 *   READY_TO_ASSIGN    advance paid (or none needed) — admin assigns a vendor or broadcasts the job
 *   OFFERED            sent to one vendor (assign) or every vendor of the zone (broadcast); waiting for an accept
 *   SCHEDULED          a vendor accepted; the visit days are fixed
 *   IN_PROGRESS        the first day's work report is in
 *   COMPLETION_PENDING the vendor marked the work complete; the customer gives them the OTP
 *   COMPLETED          the customer confirmed; the balance is collected
 *   CANCELLED
 */

const STATUSES = ['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'OFFERED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING', 'COMPLETED', 'CANCELLED'];

// What a painter can tick on the "Today's work done" form.
const WORK_TASKS = [
  'Surface cleaning & sanding',
  'Crack filling / repair',
  'Putty – 1st coat',
  'Putty – 2nd coat',
  'Primer coat',
  'Paint – 1st coat',
  'Paint – 2nd coat',
  'Paint – final / touch-up',
  'Door / window enamel',
  'Waterproofing',
  'Masking & covering',
  'Cleanup'
];

const paymentSchema = new mongoose.Schema({
  amount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['none', 'pending', 'paid'], default: 'none' },
  method: { type: String, enum: ['', 'online', 'cash', 'offline'], default: '' },
  razorpayOrderId: { type: String, default: null },
  razorpayPaymentId: { type: String, default: null },
  paidAt: { type: Date, default: null },
  note: { type: String, default: '' },
  markedBy: { type: String, default: '' }, // who recorded an offline / cash payment
  // who actually got money paid outside the app. '' on older records = the vendor.
  receivedBy: { type: String, enum: ['', 'admin', 'vendor'], default: '' }
}, { _id: false });

const painterSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, required: true, trim: true },
  aadhaarNumber: { type: String, required: true, trim: true }, // 12 digits; never sent to the customer
  aadhaarPhoto: { type: String, default: '' },
  addedAt: { type: Date, default: Date.now }
});

const workAreaSchema = new mongoose.Schema({
  room: { type: String, default: '' },
  wall: { type: String, default: '' } // '' = the whole room; 'Ceiling' for the ceiling
}, { _id: false });

const visitSchema = new mongoose.Schema({
  date: { type: Date, required: true }, // the day (00:00 IST)
  dayKey: { type: String, required: true }, // YYYY-MM-DD (IST)
  status: { type: String, enum: ['scheduled', 'done'], default: 'scheduled' },
  report: {
    tasks: [{ type: String }],
    areas: [workAreaSchema],
    progressPercent: { type: Number, default: 0, min: 0, max: 100 }, // overall job progress after this day
    paintersPresent: { type: Number, default: 0, min: 0 },
    note: { type: String, default: '', maxlength: 1000 },
    photos: [{ type: String }],
    submittedAt: { type: Date, default: null },
    // where the phone was when the report was sent ('' = not checked); see utils/paintingSiteCheck.js
    geo: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      accuracy: { type: Number, default: null },
      distanceM: { type: Number, default: null },
      status: { type: String, enum: ['', 'ok', 'far', 'missing', 'no_site'], default: '' },
      clearedAt: { type: Date, default: null }, // admin looked at it and accepted it
      clearedBy: { type: String, default: '' }
    }
  }
});

const timelineSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  byType: { type: String, enum: ['ADMIN', 'VENDOR', 'USER', 'SYSTEM'], default: 'SYSTEM' },
  byName: { type: String, default: '' },
  action: { type: String, required: true },
  note: { type: String, default: '' }
}, { _id: false });

const paintingJobSchema = new mongoose.Schema({
  consultationId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaintingConsultation', required: true, unique: true },
  quotationId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaintingQuotation', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null, index: true },
  surveyVendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
  jobNumber: { type: String, unique: true },

  propertyType: { type: String, default: '' },
  address: { type: Object, default: {} },
  customerName: { type: String, default: '' },
  customerPhone: { type: String, default: '' },

  totalAmount: { type: Number, default: 0 },
  // The labour on the accepted quotation — the vendor gets a % of it (see settlementOf).
  // Kept here too so a payout never depends on re-reading the quotation.
  labourAmount: { type: Number, default: 0 },
  // The material money on the accepted quotation: passed on to the vendor to pay the shop (null on older jobs)
  materialAmount: { type: Number, default: null },
  // Material money already added to a vendor's wallet when the advance came in (Painting Settings)
  materialAdvance: {
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    amount: { type: Number, default: 0 },
    at: { type: Date, default: null }
  },
  expectedStartDate: { type: Date, default: null }, // what the customer asked for
  customerNote: { type: String, default: '' },

  status: { type: String, enum: STATUSES, default: 'AWAITING_APPROVAL', index: true },

  advance: { type: paymentSchema, default: () => ({}) },
  balance: { type: paymentSchema, default: () => ({}) },

  // who does the work
  assignMode: { type: String, enum: ['', 'assign', 'broadcast'], default: '' },
  offeredVendorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }], // assign: the one; broadcast: the zone's vendors
  declinedVendorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }],
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null, index: true },
  offeredAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },

  // the plan admin set
  startDate: { type: Date, default: null },
  paintersPlanned: { type: Number, default: 0, min: 0 },
  visits: [visitSchema],

  painters: [painterSchema],

  completion: {
    otp: { type: String, default: null },
    otpExpiresAt: { type: Date, default: null },
    requestedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null }
  },

  // Part of the vendor's EARNING given after the first day's work report (Painting Settings). If the job is
  // cancelled it is added to that vendor's dues (recoveredAt).
  vendorAdvance: {
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    amount: { type: Number, default: 0 },
    percent: { type: Number, default: 0 },
    at: { type: Date, default: null },
    recoveredAt: { type: Date, default: null }
  },

  // The vendor's payout, worked out ONCE when the work is complete and fully paid (see settleJobPayout in
  // paintingJobService). A snapshot: changing anything in Painting Settings later never alters a settled job.
  // The percentage fields are null on jobs settled before they existed (those paid 100% of the labour).
  payout: {
    settled: { type: Boolean, default: false },
    settledAt: { type: Date, default: null },
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    total: { type: Number, default: 0 },            // job total (GST inclusive)
    vendorPercent: { type: Number, default: 0 },    // vendorShare as a % of the total
    labour: { type: Number, default: null },        // the labour on the quotation
    vendorLabourPercent: { type: Number, default: null }, // the % of the labour set in Painting Settings at that moment
    vendorShare: { type: Number, default: 0 },      // labour x vendorLabourPercent
    vendorSgst: { type: Number, default: 0 },
    vendorCgst: { type: Number, default: 0 },
    vendorSgstPercent: { type: Number, default: null },
    vendorCgstPercent: { type: Number, default: null },
    vendorPlatformCommission: { type: Number, default: 0 },
    vendorPlatformCommissionPercent: { type: Number, default: null },
    vendorLevel: { type: String, default: '' },
    vendorLevelCommission: { type: Number, default: 0 },
    vendorLevelCommissionPercent: { type: Number, default: null },
    vendorTds: { type: Number, default: 0 },        // TDS withheld from the vendor's earning (% of vendorNetBeforeTds)
    vendorTdsPercent: { type: Number, default: null },
    vendorNetBeforeTds: { type: Number, default: 0 },
    vendorNet: { type: Number, default: 0 },        // what the vendor earns (share - taxes - commissions - TDS)
    materialAmount: { type: Number, default: 0 },   // material money passed on to the vendor
    materialEarly: { type: Number, default: 0 },    // the part of it already given with the advance
    earningEarly: { type: Number, default: 0 },     // the part of vendorNet already given as the vendor advance
    platformShare: { type: Number, default: 0 },    // total - vendorShare - materialAmount
    platformGst: { type: Number, default: 0 },
    platformGstPercent: { type: Number, default: null },
    platformNet: { type: Number, default: 0 },      // platformShare - GST + the commissions
    heldByVendor: { type: Number, default: 0 },     // customer money the vendor collected in cash
    heldByPlatform: { type: Number, default: 0 },   // customer money that was paid online (the platform has it)
    creditedToWallet: { type: Number, default: 0 }, // paid to the vendor's wallet (platform held more than the platform share)
    cashKept: { type: Number, default: 0 },         // earning the vendor already holds in cash
    adminDue: { type: Number, default: 0 }          // cash the vendor holds beyond their earning: owed to admin (wallet dues)
  },

  timeline: [timelineSchema]
}, { timestamps: true });

paintingJobSchema.pre('validate', function setNumber(next) {
  if (!this.jobNumber) {
    const d = new Date();
    const stamp = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    this.jobNumber = `PJ-${stamp}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  }
  next();
});

module.exports = mongoose.model('PaintingJob', paintingJobSchema);
module.exports.STATUSES = STATUSES;
module.exports.WORK_TASKS = WORK_TASKS;
