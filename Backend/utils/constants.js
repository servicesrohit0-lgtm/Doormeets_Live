/**
 * Application Constants
 */
// User Roles

const USER_ROLES = {
  USER: 'USER',
  VENDOR: 'VENDOR',
  WORKER: 'WORKER',
  ADMIN: 'ADMIN',
  SHOP_OWNER: 'SHOP_OWNER'
};
// Admin Roles (sub-roles within admin)
const ADMIN_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ZONE_ADMIN: 'ZONE_ADMIN',
  CITY_ADMIN: 'ZONE_ADMIN' // Alias for backward compatibility
};

// Permission Keys for City Admins
const PERMISSION_KEYS = [
  'view_dashboard',
  'view_vendors',
  'view_vendors_all',
  'view_vendors_zone',
  'view_vendors_manual',
  'view_vendors_bookings',
  'view_vendors_analytics',
  'view_vendors_police',
  'view_vendors_partner_registration',
  'view_vendors_incentives',
  'view_vendors_wallets',
  'view_workers',
  'view_workers_all',
  'view_workers_jobs',
  'view_workers_analytics',
  'view_workers_payments',
  'view_users',
  'view_users_all',
  'view_search_details',
  'view_users_customers',
  'view_crm_logs',
  'view_call_plan',
  'view_vendor_signups',
  'view_vendor_active',
  'view_ivr_numbers',
  'view_users_bookings',
  'view_users_analytics',
  'view_users_referrals',
  'view_bookings',
  'view_bookings_all',
  'view_bookings_tracking',
  'view_bookings_notifications',
  'view_bookings_instant',
  'view_analytics',
  'view_payments',
  'view_payments_overview',
  'view_payments_users',
  'view_payments_workers',
  'view_payments_vendors',
  'view_payments_revenue',
  'view_payments_reports',
  'view_payments_tds',
  'view_reports',
  'view_reports_revenue',
  'view_reports_bookings',
  'view_reports_payments',
  'view_reports_tds',
  'manage_homepage',      // can edit homepage content for their city
  'manage_banners',       // can manage offer banners for their city
  'manage_support',       // can respond to support tickets
  'manage_training',      // can manage training content
  'manage_notifications', // can send push notifications
  'propose_categories',   // can propose new categories (needs super admin approval)
  'propose_brands',       // can propose new brands (needs super admin approval) — was
                           // referenced by cityAdminRequestController but never defined here,
                           // so brand proposals 403'd unconditionally for every non-super admin
  'view_reviews',
  'view_settlements',
  'view_commissions',
  'manage_plans',
  'view_subscriptions',
  'view_police_verification',
  'view_vendor_requests',
  'view_vendor_services',
  'view_vendor_parts',
  'view_scrap_items',
  'manage_promos',
  'manage_gift_vouchers',
  'view_zone_management',
  'view_heatmap',
  'view_vendor_leaderboard',
  'view_vendor_dashboard',
  'view_vendor_offline_requests',
  'view_level_settings',
  'view_shop_owners',
  'view_financial_info',
  'view_credit_packages',
  'view_package_based',
  'view_painting',
  'view_help_categories',
  'view_sos_alerts',
  'view_user_tickets',
  'manage_settings',
  'manage_dev_settings',
  'view_deleted_accounts',
  'manage_about_page',
  'manage_cancellation_policy',
  'manage_privacy_policy',
];


// Token Types
const TOKEN_TYPES = {
  EMAIL_VERIFICATION: 'EMAIL_VERIFICATION',
  PASSWORD_RESET: 'PASSWORD_RESET',
  PHONE_VERIFICATION: 'PHONE_VERIFICATION',
  REFRESH_TOKEN: 'REFRESH_TOKEN'
};

// Vendor Approval Status
const VENDOR_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  SUSPENDED: 'suspended',
  UNDER_REVIEW: 'under_review',
  TRAINING_COMPLETED: 'training_completed',
  TRAINING_PENDING: 'training_pending', // Docs approved, training not yet done
  TRAINING_FAILED: 'training_failed'    // Failed training (score < 50%)
};

// Training Levels
const TRAINING_LEVELS = {
  L1: 'L1', // 80%+ (premium — priority job allocation)
  L2: 'L2', // 50-79% (standard)
  L3: 'L3'  // <50% (must retrain, restricted)
};

// Training Score Thresholds
const TRAINING_SCORE_THRESHOLDS = {
  L1_MIN: 80,
  L2_MIN: 50
};

// Training Status
const TRAINING_STATUS = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  FAILED: 'failed'
};

// Worker Status
const WORKER_STATUS = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  SUSPENDED: 'suspended',
  ONLINE: 'ONLINE',
  OFFLINE: 'OFFLINE',
  BUSY: 'BUSY'
};

// Booking Status
const BOOKING_STATUS = {
  SEARCHING: 'searching', // Initial search phase
  REQUESTED: 'requested', // Waiting for vendor to accept
  AWAITING_PAYMENT: 'awaiting_payment', // Accepted by vendor, waiting for user payment
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  ACCEPTED: 'accepted',
  ASSIGNED: 'assigned',
  JOURNEY_STARTED: 'journey_started',
  VISITED: 'visited',
  IN_PROGRESS: 'in_progress',
  WORK_DONE: 'work_done',
  WORK_DONE_SUBMITTED: 'work_done_submitted',
  COMPLETED: 'completed',
  BIDDING: 'bidding', // Open for bidding
  CANCELLED: 'cancelled',
  REJECTED: 'rejected',
  NO_VENDORS: 'no_vendors',
  PENDING_ADMIN: 'pending_admin',
  AWAITING_NEXT_VISIT: 'awaiting_next_visit'
};

// Payment Status
const PAYMENT_STATUS = {
  PENDING: 'pending',
  SUCCESS: 'success',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  COLLECTED_BY_VENDOR: 'collected_by_vendor',
  PLAN_COVERED: 'plan_covered', // For plan_benefit bookings until bill is finalized
  COMPLETED: 'completed',
  PARTIALLY_PAID: 'partially_paid'
};

// A completed booking is "paid" (counts toward any revenue/finance figure) if its paymentStatus
// is any of these — one shared list so every admin report/dashboard query filtering on it stays
// in sync, instead of separate copies quietly drifting apart. PAYMENT_STATUS.COMPLETED
// ('completed') is the value processBookingCompletion (services/commissionService.js — the
// actual, current completion path for every cash AND online booking) sets on every single
// booking it finishes; a filter missing it makes every completed booking's revenue invisible,
// even though plain status-based counts (which don't filter on paymentStatus at all) look right.
// 'collected by vendor' (with spaces) is the legacy string an older cash-collection path
// (vendorWalletController.js#recordCashCollection) used before COLLECTED_BY_VENDOR's underscore
// form existed.
const PAID_PAYMENT_STATUSES = [
  PAYMENT_STATUS.SUCCESS, PAYMENT_STATUS.COLLECTED_BY_VENDOR, PAYMENT_STATUS.COMPLETED,
  'success', 'collected_by_vendor', 'collected_by_worker', 'collected by vendor', 'paid', 'completed'
];

// Service Status
const SERVICE_STATUS = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  DELETED: 'deleted',
  COMING_SOON: 'coming_soon'
};

// Bill Status
const BILL_STATUS = {
  DRAFT: 'draft',
  GENERATED: 'generated',
  PAID: 'paid',
  CANCELLED: 'cancelled'
};

// How long a customer can self-cancel a booking with no vendor assigned yet (ms). Shared by
// every place that enforces this window — matches Frontend/src/utils/timeSlotUtils.js's
// CANCEL_WINDOW_MS so both sides can never silently drift apart.
const CANCEL_WINDOW_MS = 3 * 60 * 1000;

module.exports = {
  USER_ROLES,
  ADMIN_ROLES,
  PERMISSION_KEYS,
  TOKEN_TYPES,
  VENDOR_STATUS,
  WORKER_STATUS,
  BOOKING_STATUS,
  PAYMENT_STATUS,
  PAID_PAYMENT_STATUSES,
  SERVICE_STATUS,
  BILL_STATUS,
  TRAINING_LEVELS,
  TRAINING_SCORE_THRESHOLDS,
  TRAINING_STATUS,
  CANCEL_WINDOW_MS
};
