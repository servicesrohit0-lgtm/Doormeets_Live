const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  sender: {
    type: String,
    enum: ['vendor', 'admin', 'user', 'worker'],
    required: true
  },
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: 'senderModel',
    required: true
  },
  senderModel: {
    type: String,
    enum: ['Vendor', 'Admin', 'User', 'Worker'],
    required: true
  },
  message: {
    type: String,
    required: true
  },
  attachment: {
    type: String, // URL to cloudinary
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const internalNoteSchema = new mongoose.Schema({
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true
  },
  adminName: {
    type: String,
    default: 'Admin'
  },
  note: {
    type: String,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const timelineEventSchema = new mongoose.Schema({
  action: {
    type: String,
    required: true
  },
  performedBy: {
    type: String,
    required: true
  },
  performedById: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  performedByModel: {
    type: String,
    enum: ['Admin', 'User', 'Vendor', 'Worker', 'System'],
    default: 'Admin'
  },
  details: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const ticketSchema = new mongoose.Schema({
  ticketNumber: {
    type: String,
    unique: true
  },
  creatorRole: {
    type: String,
    enum: ['vendor', 'user', 'worker'],
    required: true
  },
  creatorId: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: 'creatorModel',
    required: true
  },
  creatorModel: {
    type: String,
    enum: ['Vendor', 'User', 'Worker'],
    required: true
  },
  // Best-effort zone of the creator (vendor/worker's own zone, or resolved from the user's most
  // recent booking) at creation time, so a Zone Admin's complaint/support views can be scoped.
  // Null when it couldn't be determined — visible to Super Admin only, same as any other
  // pre-migration zoneless record.
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  subject: {
    type: String,
    required: true,
    trim: true
  },
  category: {
    type: String,
    enum: [
      'general', 'payout', 'booking', 'account', 'technical', 'other', // legacy values, kept so old tickets still validate
      'service_issue', 'booking_issue', 'refund_issue', 'payment_issue', 'complaint',
      'worker_vendor_issue', 'cancellation_issue', 'technical_issue', 'account_profile_issue',
      'wallet_issue', 'pricing_charges', 'feedback_suggestion'
    ],
    default: 'general'
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  status: {
    type: String,
    enum: ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'],
    default: 'open'
  },
  origin: {
    type: String,
    enum: ['app', 'web', 'admin', 'phone', 'booking', 'email', 'other'],
    default: 'app',
    index: true
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null,
    index: true
  },
  assignedAt: {
    type: Date,
    default: null
  },
  rating: {
    score: {
      type: Number,
      min: 1,
      max: 5,
      default: null
    },
    feedback: {
      type: String,
      default: null
    },
    ratedAt: {
      type: Date,
      default: null
    }
  },
  messages: [messageSchema],
  internalNotes: [internalNoteSchema],
  timeline: [timelineEventSchema],
  relatedBookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking',
    default: null
  },
  /**
   * Set when an admin opened this ticket on the recipient's behalf rather than the recipient
   * raising it themselves. The ticket still BELONGS to the recipient — creatorId/creatorRole
   * point at them so it appears under their "My Support Requests" and they can reply — this
   * field only records who actually started the conversation, which matters for auditing and
   * for telling a genuine complaint apart from an outreach message.
   */
  createdByAdmin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null,
    index: true
  },
  /**
   * public   = the user / vendor the ticket is about sees it (and can reply), plus the admins who
   *            can see tickets of its zone and whoever it is assigned to.
   * internal = a staff-only ticket ABOUT a user / vendor: they never see it and are never told. Only
   *            the admin it is assigned to (a zone admin) and the Super Admin see it.
   * Tickets from before this field have none and count as public.
   */
  visibility: {
    type: String,
    enum: ['public', 'internal'],
    default: 'public',
    index: true
  },
  /**
   * Shared id across every ticket created by one "send to all users" action, so a broadcast can
   * be filtered or counted as a single event instead of N unrelated tickets.
   */
  broadcastId: {
    type: String,
    default: null,
    index: true
  }
}, {
  timestamps: true
});

// Generate ticket number before saving
ticketSchema.pre('save', async function (next) {
  if (!this.ticketNumber) {
    const date = new Date();
    const dateStr = `${date.getFullYear()}${(date.getMonth() + 1).toString().padStart(2, '0')}${date.getDate().toString().padStart(2, '0')}`;
    const prefix = this.creatorRole === 'vendor' ? 'V' : this.creatorRole === 'worker' ? 'W' : 'U';
    // Retry on collision — the 4-digit suffix only has 9000 values per day per prefix.
    for (let attempt = 0; attempt < 10 && !this.ticketNumber; attempt++) {
      const candidate = `TKT-${prefix}-${dateStr}-${Math.floor(1000 + Math.random() * 9000)}`;
      const taken = await this.constructor.exists({ ticketNumber: candidate });
      if (!taken) this.ticketNumber = candidate;
    }
    if (!this.ticketNumber) {
      this.ticketNumber = `TKT-${prefix}-${dateStr}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    }
  }

  // Ensure initial timeline entry exists
  if (this.isNew && (!this.timeline || this.timeline.length === 0)) {
    const creatorLabel = this.creatorRole === 'vendor' ? 'Vendor' : this.creatorRole === 'worker' ? 'Worker' : 'Customer';
    this.timeline = [{
      action: 'created',
      performedBy: this.createdByAdmin ? 'Admin (Outreach)' : creatorLabel,
      performedById: this.createdByAdmin || this.creatorId,
      performedByModel: this.createdByAdmin ? 'Admin' : this.creatorModel,
      details: `Ticket opened with subject: "${this.subject}" via ${this.origin || 'app'}`,
      createdAt: this.createdAt || new Date()
    }];
  }

  next();
});

module.exports = mongoose.model('Ticket', ticketSchema);
