const mongoose = require('mongoose');

/**
 * Notification Model
 * Stores notifications for users, vendors, workers, and admins
 */
const notificationSchema = new mongoose.Schema({
  // Recipient Information
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    default: null,
    index: true
  },
  workerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Worker',
    default: null,
    index: true
  },
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null,
    index: true
  },
  // Notification Type
  type: {
    type: String,
    required: true,
    enum: [
      'booking_created',
      'booking_request',      // New booking request to vendor
      'booking_requested',    // New booking created confirmation to user
      'booking_accepted',     // Vendor accepted booking
      'booking_confirmed',
      'booking_cancelled',
      'booking_completed',
      'booking_rejected',
      'booking_rescheduled',
      'booking_addon',                // Extra services added to booking (admin/vendor)
      'consultant_products_recommended', // Consultant confirmed which products suit the customer's home
      'product_order_update',            // Customer ordered / vendor updated a consultant-recommended product order
      'reschedule_request',             // User requested a new time; sent to the assigned vendor for approval
      'reschedule_accepted',            // Vendor accepted the user's requested new time
      'reschedule_rejected',            // Vendor rejected/timed out; vendor freed, re-broadcasting for new time
      'booking_reconfirmation_request', // 30-min before slot reminder
      'booking_escalation',             // Admin alert: vendor missed reconfirmation
      'booking_reminder',               // Admin-configured "you have a booking at X" reminder
      'job_accepted',
      'job_rejected',
      'job_cancelled',
      'worker_assigned',
      'worker_started',
      'worker_completed',
      'work_done',
      'work_done_submitted',  // Worker submitted completed work for vendor approval
      'work_approved',        // Vendor approved a worker's submitted work
      'work_completed',       // Added for vendor self completion
      'vendor_reached',
      'journey_started',
      'visit_verified',
      'visit_completed',
      'payment_received',
      'payment_success',
      'payment_failed',
      'payment_refunded',
      'review_submitted',
      'vendor_approved',
      'vendor_rejected',
      'vendor_strike',
      'wallet_topup',
      'payout_requested',
      'payout_processed',
      'scrap_listed',
      'new_scrap_added',
      'scrap_accepted',
      'scrap_completed',
      'vendor_withdrawal_request',
      'worker_withdrawal_request',    // Worker requested a payout — sent to admin AND their vendor
      'worker_withdrawal_approved',   // Vendor/admin approved a worker's withdrawal request
      'worker_withdrawal_rejected',   // Vendor/admin rejected a worker's withdrawal request
      'new_vendor_registration',
      'retraining_assigned',  // Admin forced vendor retraining
      'account_frozen',       // Admin froze vendor account
      'account_unfrozen',     // Admin unfroze vendor account
      'vendor_cash_limit_exceeded', // Admin alert: vendor's cash-collected debt outran their cash limit
      // ─── Painting Consultation Tracking ───
      'painting_vendor_assigned',     // User notified: vendor accepted their request
      'painting_vendor_en_route',     // User notified: vendor is on the way
      'painting_inspection_started',  // User notified: inspection began
      'painting_inspection_complete', // User notified: inspection done, quote incoming
      'painting_slot_confirmed',      // User notified: scheduled slot confirmed by vendor
      'loyalty_points_earned',        // User notified: earned loyalty points on a completed booking
      'referral_earned',              // Referee's signup bonus, or referrer's reward after referee's first booking
      'shop_referral_earned',         // Shop owner/vendor referral reward credited
      'admin_approval_request',       // Maker-checker: a request needs approval / was decided (Roles & Permissions)
      'admin_booking_requested',      // Admin (zone or super) notified: booking needs manual vendor assignment
      'general',
      'admin_broadcast'               // Admin manually sent broadcast/targeted notification
    ],
    index: true
  },
  // Notification Content
  title: {
    type: String,
    required: true,
    trim: true
  },
  message: {
    type: String,
    required: true,
    trim: true
  },
  // Related Entity (optional)
  relatedId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  relatedType: {
    type: String,
    enum: ['booking', 'payment', 'user', 'vendor', 'worker', 'service', 'scrap', 'withdrawal', 'training', 'painting_consultation', 'ticket'],
    default: null
  },
  // Notification Status
  isRead: {
    type: Boolean,
    default: false,
    index: true
  },
  readAt: {
    type: Date,
    default: null
  },
  // Rich Notification Fields (for admin_broadcast)
  imageUrl: {
    type: String,
    default: null
  },
  actionUrl: {
    type: String,
    default: null
  },
  // Additional Data
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, {
  timestamps: true
});

// Indexes for faster queries
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ vendorId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ workerId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ adminId: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);

