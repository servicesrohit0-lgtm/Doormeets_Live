/**
 * Which page + action every admin API needs. Checked by ./guard.js for admins that have a Role.
 *
 *   [METHOD, path (express style), pages, action]
 *   pages : a page id, or a list (any one of them is enough, for data several pages show), or
 *           SHARED  - any admin with a role (reference data, own profile, uploads, badge counts)
 *           SUPER   - left to the route's own Super Admin check
 *   action: view | create | edit | delete | assign | approve | export | process | configure | suspend | refund
 *           SETTINGS - PUT /settings: every key in the body must belong to a page the admin may configure
 *
 * Every admin route must match exactly one rule; scripts/checkAdminRouteRules.js fails if one does not.
 */
const SHARED = 'SHARED';
const SUPER = 'SUPER';

const BOOKING_VIEW = ['bookings_all', 'bookings_create', 'bookings_tracking', 'bookings_notifications', 'bookings_instant', 'bookings_reassign', 'users_bookings', 'vendors_bookings', 'vendors_manual'];
const BOOKING_ASSIGN = ['bookings_all', 'vendors_manual', 'bookings_reassign', 'bookings_create'];
const VENDOR_VIEW = ['vendors_all', 'vendors_manual', 'vendors_bookings', 'vendors_analytics', 'vendors_police', 'vendors_incentives', 'vendors_wallets', 'vendor_leaderboard', 'settlements_dues', 'training', 'bookings_all', 'bookings_reassign', 'vendor_subscriptions'];
const USER_VIEW = ['users_all', 'users_bookings', 'users_analytics', 'users_customers'];
const PEOPLE_EDIT = ['users_all', 'users_customers'];
const VENDOR_LISTS = ['vendor_signups', 'vendor_active'];
const WORKER_VIEW = ['workers_all', 'workers_jobs', 'workers_analytics', 'workers_payments', 'bookings_all'];
const PAYMENT_VIEW = ['payments_overview', 'payments_taxes', 'payments_gst', 'payments_users', 'payments_workers', 'payments_vendors', 'payments_revenue', 'payments_reports'];
const REPORT_VIEW = ['reports_revenue', 'reports_bookings', 'payments_reports'];
const SETTLEMENT_VIEW = ['settlements_pending', 'settlements_withdrawals', 'settlements_dues', 'settlements_history'];
const HOME_EDIT = ['home_main', 'home_combined', 'home_featured', 'home_popular'];
const HOME_VIEW = ['home_main', 'home_interests', 'home_combined', 'home_featured', 'home_popular', 'home_image_boxes', 'home_professions', 'catalog'];
const SETTINGS_READERS = ['settlements_pending', 'settlements_withdrawals', 'settlements_dues', 'settlements_history', 'bookings_create', 'settings', 'financial_info', 'level_settings', 'users_referrals', 'shop_referrals', 'bookings_instant', 'plans', 'about_page', 'cancellation_policy', 'privacy', 'training', 'home_loyalty', 'credit_packages', 'commission', 'package_based', 'catalog', 'vendors_police'];
const SUPPORT = ['support', 'user_tickets'];

const RULES = [
  // ── auth / own account ─────────────────────────────────────────────
  ['POST', '/api/admin/auth/login', SHARED, 'view'],
  ['POST', '/api/admin/auth/logout', SHARED, 'view'],
  ['GET', '/api/admin/auth/profile', SHARED, 'view'],
  ['PUT', '/api/admin/auth/profile', SHARED, 'view'],
  ['GET', '/api/admin/auth/wallet-limit', SHARED, 'view'],
  ['GET', '/api/notifications/admin', SHARED, 'view'],

  // ── uploads (used by every editing page; the file type is checked by the storage service) ──
  ['GET', '/api/admin/upload/sign-signature', SHARED, 'view'],
  ['POST', '/api/admin/upload/file', SHARED, 'view'],
  ['POST', '/api/admin/upload', SHARED, 'view'],
  ['POST', '/api/admin/upload/video', SHARED, 'view'],

  // ── zones & cities (Super Admin only on the server) ────────────────
  ['POST', '/api/admin/zones', SUPER, 'create'],
  ['GET', '/api/admin/zones', SUPER, 'view'],
  ['GET', '/api/admin/zones/:id', SUPER, 'view'],
  ['PUT', '/api/admin/zones/:id', SUPER, 'edit'],
  ['DELETE', '/api/admin/zones/:id', SUPER, 'delete'],
  ['GET', '/api/admin/heatmap/overview', 'heatmap', 'view'],
  ['GET', '/api/admin/cities', SUPER, 'view'],
  ['GET', '/api/admin/cities/:id', SUPER, 'view'],
  ['POST', '/api/admin/cities', SUPER, 'create'],
  ['PUT', '/api/admin/cities/:id', SUPER, 'edit'],
  ['DELETE', '/api/admin/cities/:id', SUPER, 'delete'],
  ['PATCH', '/api/admin/cities/:id/status', SUPER, 'edit'],

  // ── dashboard ──────────────────────────────────────────────────────
  ['GET', '/api/admin/dashboard/stats', SHARED, 'view'], // sidebar badge counts for everyone (zone-filtered)
  ['GET', '/api/admin/dashboard/revenue', ['dashboard', 'reports_revenue', 'reports_bookings'], 'view'],
  ['GET', '/api/admin/dashboard/bookings/trends', ['dashboard', 'reports_revenue', 'reports_bookings'], 'view'],
  ['GET', '/api/admin/dashboard/users/growth', ['dashboard', 'reports_revenue', 'reports_bookings'], 'view'],

  // ── users ──────────────────────────────────────────────────────────
  ['GET', '/api/admin/users', [...USER_VIEW, 'notifications', 'bookings_create', 'promos'], 'view'],
  ['POST', '/api/admin/users', 'users_all', 'create'],
  ['GET', '/api/admin/users/bookings', 'users_bookings', 'view'],
  ['GET', '/api/admin/users/referral/stats', 'users_referrals', 'view'],
  ['GET', '/api/admin/users/referrals/list', 'users_referrals', 'view'],
  ['GET', '/api/admin/users/:id', USER_VIEW, 'view'],
  ['PUT', '/api/admin/users/:id', 'users_all', 'edit'],
  ['PUT', '/api/admin/users/:id/status', 'users_all', 'suspend'],
  ['DELETE', '/api/admin/users/:id', 'users_all', 'delete'],
  ['GET', '/api/admin/users/:id/bookings', USER_VIEW, 'view'],
  ['GET', '/api/admin/users/:id/wallet', USER_VIEW, 'view'],
  ['POST', '/api/admin/users/:id/wallet/adjust', 'users_all', 'process'],

  // Customer-support lists (Admin > Users / Customers) — controllers/adminControllers/crm*.js
  ['GET', '/api/admin/crm/people', USER_VIEW, 'view'],
  ['GET', '/api/admin/crm/people/stats', USER_VIEW, 'view'],
  ['GET', '/api/admin/crm/search-details', [...USER_VIEW, ...VENDOR_LISTS], 'view'],
  ['GET', '/api/admin/crm/people/template', 'users_all', 'create'],
  ['GET', '/api/admin/crm/people/export', PEOPLE_EDIT, 'export'],
  ['POST', '/api/admin/crm/people/mark-exported', PEOPLE_EDIT, 'export'],
  ['POST', '/api/admin/crm/people/:id/sync', PEOPLE_EDIT, 'edit'],
  ['POST', '/api/admin/crm/people/:id/sheet-sync', PEOPLE_EDIT, 'export'],
  ['GET', '/api/admin/crm/sheet/status', PEOPLE_EDIT, 'export'],
  ['POST', '/api/admin/crm/sheet/push-all', PEOPLE_EDIT, 'export'],
  ['POST', '/api/admin/crm/people/import', 'users_all', 'create'],
  ['POST', '/api/admin/crm/people', 'users_all', 'create'],
  ['PUT', '/api/admin/crm/people/:id', PEOPLE_EDIT, 'edit'],
  ['POST', '/api/admin/crm/people/:id/contacted', USER_VIEW, 'view'],
  ['GET', '/api/admin/crm/people/:id/history', USER_VIEW, 'view'],
  ['GET', '/api/admin/crm/ivr', ['ivr_numbers', 'users_all'], 'view'],
  ['POST', '/api/admin/crm/ivr', 'ivr_numbers', 'create'],
  ['PUT', '/api/admin/crm/ivr/:id', 'ivr_numbers', 'edit'],
  ['DELETE', '/api/admin/crm/ivr/:id', 'ivr_numbers', 'delete'],
  ['POST', '/api/admin/crm/people/assign-ivr', ['ivr_numbers', 'users_all'], 'edit'],
  ['POST', '/api/admin/crm/vendors/assign-ivr', ['ivr_numbers', ...VENDOR_LISTS], 'edit'],

  ['GET', '/api/admin/crm/vendors', VENDOR_LISTS, 'view'],
  ['GET', '/api/admin/crm/vendors/stats', VENDOR_LISTS, 'view'],
  ['GET', '/api/admin/crm/vendors/export', VENDOR_LISTS, 'export'],
  ['POST', '/api/admin/crm/vendors/:id/sheet-sync', VENDOR_LISTS, 'export'],
  ['POST', '/api/admin/crm/sheet/push-all-vendors', VENDOR_LISTS, 'export'],
  ['PUT', '/api/admin/crm/vendors/:id', VENDOR_LISTS, 'edit'],
  ['POST', '/api/admin/crm/vendors/:id/contacted', VENDOR_LISTS, 'view'],
  ['GET', '/api/admin/crm/vendors/:id/history', VENDOR_LISTS, 'view'],

  ['GET', '/api/admin/crm/call-plan', 'call_plan', 'view'],
  ['GET', '/api/admin/crm/call-plan/days', 'call_plan', 'view'],
  ['GET', '/api/admin/crm/call-plan/summary', ['call_plan', 'users_all', ...VENDOR_LISTS], 'view'],
  ['GET', '/api/admin/crm/call-plan/template', 'call_plan', 'create'],
  ['POST', '/api/admin/crm/call-plan/import', 'call_plan', 'create'],
  ['POST', '/api/admin/crm/call-plan/assign', 'call_plan', 'edit'],
  ['POST', '/api/admin/crm/call-plan/:id/call', 'call_plan', 'edit'],
  ['PUT', '/api/admin/crm/call-plan/:id', 'call_plan', 'view'],

  ['GET', '/api/admin/crm/logs', 'crm_logs', 'view'],
  ['GET', '/api/admin/crm/logs/admins', 'crm_logs', 'view'],
  ['GET', '/api/admin/crm/zone-services', SHARED, 'view'],
  ['GET', '/api/admin/crm/tags', SHARED, 'view'],
  ['POST', '/api/admin/crm/tags', PEOPLE_EDIT, 'edit'],
  ['PUT', '/api/admin/crm/tags/:id', PEOPLE_EDIT, 'edit'],
  ['DELETE', '/api/admin/crm/tags/:id', PEOPLE_EDIT, 'delete'],

  // ── vendors ────────────────────────────────────────────────────────
  ['GET', '/api/admin/vendors/incentives/stats', 'vendors_incentives', 'view'],
  ['GET', '/api/admin/vendors/incentives/history', 'vendors_incentives', 'view'],
  ['POST', '/api/admin/vendors/:id/incentive', 'vendors_incentives', 'create'],
  ['GET', '/api/admin/vendors/wallets', 'vendors_wallets', 'view'],
  ['PATCH', '/api/admin/vendors/:id/wallet/freeze', 'vendors_wallets', 'suspend'],
  ['POST', '/api/admin/vendors/:id/wallet/adjust', 'vendors_wallets', 'process'],
  ['GET', '/api/admin/vendors/:id/wallet', ['vendors_wallets', 'vendors_all', 'settlements_dues'], 'view'],
  ['GET', '/api/admin/vendors/:id/wallet/transactions', ['vendors_wallets', 'vendors_all', 'settlements_dues'], 'view'],
  ['GET', '/api/admin/vendors/:id/wallet/credit-history', ['vendors_wallets', 'vendors_all', 'settlements_dues'], 'view'],
  ['GET', '/api/admin/vendors', [...VENDOR_VIEW, 'notifications', 'workers_all', 'catalog'], 'view'],
  ['POST', '/api/admin/vendors', 'vendors_all', 'create'],
  ['GET', '/api/admin/vendors/bookings', 'vendors_bookings', 'view'],
  ['GET', '/api/admin/vendors/payments', ['payments_vendors', 'vendors_all'], 'view'],
  ['GET', '/api/admin/vendors/leaderboard', 'vendor_leaderboard', 'view'],
  ['GET', '/api/admin/vendors/:id', VENDOR_VIEW, 'view'],
  ['POST', '/api/admin/vendors/:id/approve', 'vendors_all', 'approve'],
  ['POST', '/api/admin/vendors/:id/reject', 'vendors_all', 'approve'],
  ['POST', '/api/admin/vendors/:id/suspend', 'vendors_all', 'suspend'],
  ['PATCH', '/api/admin/vendors/:id/status', 'vendors_all', 'suspend'],
  ['DELETE', '/api/admin/vendors/:id', 'vendors_all', 'delete'],
  ['GET', '/api/admin/vendors/:id/bookings', VENDOR_VIEW, 'view'],
  ['GET', '/api/admin/vendors/:id/earnings', VENDOR_VIEW, 'view'],
  ['PUT', '/api/admin/vendors/:id', 'vendors_all', 'edit'],
  ['POST', '/api/admin/vendors/:id/subscription/assign', ['vendors_all', 'vendor_subscriptions'], 'assign'],
  ['POST', '/api/admin/vendors/:id/subscription/extend', ['vendors_all', 'vendor_subscriptions'], 'assign'],

  ['GET', '/api/admin/vendor-dashboard', 'vendor_dashboard', 'view'],
  ['POST', '/api/admin/vendor-dashboard/banners', 'vendor_dashboard', 'create'],
  ['PUT', '/api/admin/vendor-dashboard/banners/:bannerId', 'vendor_dashboard', 'edit'],
  ['DELETE', '/api/admin/vendor-dashboard/banners/:bannerId', 'vendor_dashboard', 'delete'],

  ['GET', '/api/admin/vendor-category-requests/count', SHARED, 'view'],
  ['GET', '/api/admin/vendor-category-requests', 'vendor_requests', 'view'],
  ['PATCH', '/api/admin/vendor-category-requests/:id', 'vendor_requests', 'approve'],
  ['GET', '/api/admin/vendor-offline-requests/count', SHARED, 'view'],
  ['GET', '/api/admin/vendor-offline-requests', 'vendor_offline', 'view'],
  ['PATCH', '/api/admin/vendor-offline-requests/:id', 'vendor_offline', 'approve'],

  ['GET', '/api/admin/police-verification', 'vendors_police', 'view'],
  ['POST', '/api/admin/police-verification/:id/approve', 'vendors_police', 'approve'],
  ['POST', '/api/admin/police-verification/:id/reject', 'vendors_police', 'approve'],
  ['PUT', '/api/admin/police-verification/:id/document', 'vendors_police', 'edit'],
  ['POST', '/api/admin/police-verification/:id/document', 'vendors_police', 'edit'],

  ['GET', '/api/admin/vendor-subscriptions/plans', ['vendor_subscriptions', 'vendors_all'], 'view'],
  ['POST', '/api/admin/vendor-subscriptions/plans', 'vendor_subscriptions', 'create'],
  ['PUT', '/api/admin/vendor-subscriptions/plans/:id', 'vendor_subscriptions', 'edit'],
  ['DELETE', '/api/admin/vendor-subscriptions/plans/:id', 'vendor_subscriptions', 'delete'],
  ['GET', '/api/admin/vendor-subscriptions/transactions', 'vendor_subscriptions', 'view'],

  // ── shop owners ────────────────────────────────────────────────────
  ['GET', '/api/admin/shop-owners', 'shop_owners_all', 'view'],
  ['POST', '/api/admin/shop-owners', 'shop_owners_all', 'create'],
  ['GET', '/api/admin/shop-owners/:id', 'shop_owners_all', 'view'],
  ['PUT', '/api/admin/shop-owners/:id/status', 'shop_owners_all', 'suspend'],
  ['POST', '/api/admin/shop-owners/:id/wallet-adjust', 'shop_owners_all', 'process'],

  // ── workers ────────────────────────────────────────────────────────
  ['GET', '/api/admin/workers', [...WORKER_VIEW, 'notifications'], 'view'],
  ['POST', '/api/admin/workers', 'workers_all', 'create'],
  ['PUT', '/api/admin/workers/:id', 'workers_all', 'edit'],
  ['GET', '/api/admin/workers/jobs', 'workers_jobs', 'view'],
  ['GET', '/api/admin/workers/payments', ['workers_payments', 'payments_workers'], 'view'],
  ['GET', '/api/admin/workers/vendor/:vendorId/categories', ['workers_all', 'bookings_all'], 'view'],
  ['GET', '/api/admin/workers/:id', WORKER_VIEW, 'view'],
  ['POST', '/api/admin/workers/:id/approve', 'workers_all', 'approve'],
  ['POST', '/api/admin/workers/:id/reject', 'workers_all', 'approve'],
  ['POST', '/api/admin/workers/:id/suspend', 'workers_all', 'suspend'],
  ['POST', '/api/admin/workers/:id/pay', 'workers_payments', 'process'],
  ['PATCH', '/api/admin/workers/:id/status', 'workers_all', 'suspend'],
  ['DELETE', '/api/admin/workers/:id', 'workers_all', 'delete'],
  ['GET', '/api/admin/workers/:id/jobs', WORKER_VIEW, 'view'],
  ['GET', '/api/admin/workers/:id/earnings', WORKER_VIEW, 'view'],

  // ── catalog: categories, sub-categories, services, brands, pricing ─
  ['GET', '/api/admin/categories', SHARED, 'view'],
  ['GET', '/api/admin/categories/:id', SHARED, 'view'],
  ['POST', '/api/admin/categories', ['catalog', 'home_main', 'home_combined', 'package_based'], 'create'],
  ['PUT', '/api/admin/categories/:id', ['catalog', 'home_main', 'home_combined', 'package_based'], 'edit'],
  ['DELETE', '/api/admin/categories/:id', ['catalog', 'home_main', 'home_combined', 'package_based'], 'delete'],
  ['PATCH', '/api/admin/categories/:id/order', ['catalog', 'home_main', 'home_combined'], 'edit'],
  ['GET', '/api/admin/categories/interests/all', ['home_interests', 'catalog'], 'view'],
  ['GET', '/api/admin/categories/:id/interested', ['home_interests', 'catalog'], 'view'],
  ['GET', '/api/admin/professions', SHARED, 'view'],
  ['GET', '/api/admin/professions/:id', SHARED, 'view'],
  ['POST', '/api/admin/professions', 'home_professions', 'create'],
  ['PUT', '/api/admin/professions/:id', ['home_professions', 'catalog'], 'edit'],
  ['DELETE', '/api/admin/professions/:id', 'home_professions', 'delete'],
  ['POST', '/api/admin/subcategories', ['catalog', 'package_based'], 'create'],
  ['GET', '/api/admin/subcategories', SHARED, 'view'],
  ['PUT', '/api/admin/subcategories/reorder', 'catalog', 'edit'],
  ['GET', '/api/admin/subcategories/:id', SHARED, 'view'],
  ['PUT', '/api/admin/subcategories/:id', ['catalog', 'package_based'], 'edit'],
  ['DELETE', '/api/admin/subcategories/:id', ['catalog', 'package_based'], 'delete'],
  ['GET', '/api/admin/category-templates', SHARED, 'view'],
  ['GET', '/api/admin/category-templates/:code', SHARED, 'view'],
  ['PUT', '/api/admin/category-templates/:id', 'catalog', 'edit'],
  ['POST', '/api/admin/pricing', 'catalog', 'create'],
  ['POST', '/api/admin/pricing/copy-zone', 'catalog', 'edit'],
  ['GET', '/api/admin/pricing', ['catalog', 'package_based', 'bookings_create'], 'view'],
  ['PUT', '/api/admin/pricing/:id', 'catalog', 'edit'],
  ['DELETE', '/api/admin/pricing/:id', 'catalog', 'delete'],
  ['GET', '/api/admin/brands', SHARED, 'view'],
  ['GET', '/api/admin/brands/:id', SHARED, 'view'],
  ['POST', '/api/admin/brands', ['catalog', 'home_featured'], 'create'],
  ['PUT', '/api/admin/brands/:id', ['catalog', 'home_featured'], 'edit'],
  ['DELETE', '/api/admin/brands/:id', ['catalog', 'home_featured'], 'delete'],
  ['PATCH', '/api/admin/brands/:id/page', ['catalog', 'home_featured'], 'edit'],
  ['POST', '/api/admin/brands/upload-image', ['catalog', 'home_featured'], 'edit'],
  ['GET', '/api/admin/services', SHARED, 'view'],
  ['GET', '/api/admin/services/:id', SHARED, 'view'],
  ['POST', '/api/admin/services', ['catalog', 'package_based'], 'create'],
  ['PUT', '/api/admin/services/:id', ['catalog', 'package_based', 'home_popular'], 'edit'],
  ['DELETE', '/api/admin/services/:id', ['catalog', 'package_based'], 'delete'],
  ['GET', '/api/admin/services/:id/page-blocks', ['catalog', 'package_based'], 'view'],
  ['PUT', '/api/admin/services/:id/page-blocks', ['catalog', 'package_based'], 'edit'],
  ['GET', '/api/admin/services/:serviceId/fields', ['catalog', 'package_based'], 'view'],
  ['POST', '/api/admin/services/:serviceId/fields', ['catalog', 'package_based'], 'edit'],
  ['GET', '/api/admin/services/:serviceId/workflow', ['catalog', 'package_based'], 'view'],
  ['POST', '/api/admin/services/:serviceId/workflow', ['catalog', 'package_based'], 'edit'],
  ['GET', '/api/admin/services/:serviceId/pricing', ['catalog', 'package_based'], 'view'],
  ['POST', '/api/admin/services/:serviceId/pricing', ['catalog', 'package_based'], 'edit'],
  ['POST', '/api/admin/services/:serviceId/apply-template', ['catalog', 'package_based'], 'edit'],

  // ── add-on library ─────────────────────────────────────────────────
  ['GET', '/api/admin/vendor-services', ['addons', 'catalog', 'bookings_create'], 'view'],
  ['POST', '/api/admin/vendor-services', 'addons', 'create'],
  ['PUT', '/api/admin/vendor-services/:id', 'addons', 'edit'],
  ['DELETE', '/api/admin/vendor-services/:id', 'addons', 'delete'],
  ['GET', '/api/admin/vendor-parts', ['addons', 'catalog', 'bookings_create'], 'view'],
  ['POST', '/api/admin/vendor-parts', ['addons', 'catalog'], 'create'],
  ['PUT', '/api/admin/vendor-parts/:id', ['addons', 'catalog'], 'edit'],
  ['DELETE', '/api/admin/vendor-parts/:id', ['addons', 'catalog'], 'delete'],
  ['GET', '/api/admin/vendor-catalog/addons-for-service/:serviceId', SHARED, 'view'],

  // ── home page ──────────────────────────────────────────────────────
  ['GET', '/api/admin/home-content/available-items', HOME_VIEW, 'view'],
  ['GET', '/api/admin/home-content', HOME_VIEW, 'view'],
  ['PUT', '/api/admin/home-content', HOME_EDIT, 'edit'],
  ['GET', '/api/admin/image-boxes/categories', 'home_image_boxes', 'view'],
  ['GET', '/api/admin/image-boxes', 'home_image_boxes', 'view'],
  ['POST', '/api/admin/image-boxes', 'home_image_boxes', 'create'],
  ['PUT', '/api/admin/image-boxes/:id', 'home_image_boxes', 'edit'],
  ['DELETE', '/api/admin/image-boxes/:id', 'home_image_boxes', 'delete'],
  ['GET', '/api/admin/partner-registration', 'vendors_partner_registration', 'view'],
  ['GET', '/api/admin/partner-registration/incomplete', 'vendors_partner_registration', 'view'],
  ['PUT', '/api/admin/partner-registration', 'vendors_partner_registration', 'edit'],
  ['GET', '/api/admin/vendor-privacy-policy', 'home_vendor_privacy', 'view'],
  ['PUT', '/api/admin/vendor-privacy-policy', 'home_vendor_privacy', 'edit'],
  ['GET', '/api/admin/loyalty/analytics', 'home_loyalty', 'view'],

  // ── bookings ───────────────────────────────────────────────────────
  ['GET', '/api/admin/bookings', BOOKING_VIEW, 'view'],
  ['GET', '/api/admin/bookings/management/overview', BOOKING_VIEW, 'view'],
  ['GET', '/api/admin/bookings/analytics', BOOKING_VIEW, 'view'],
  ['GET', '/api/admin/bookings/lookup-customer', 'bookings_create', 'create'],
  ['GET', '/api/admin/bookings/eligible-vendors', BOOKING_ASSIGN, 'assign'],
  ['GET', '/api/admin/bookings/catalog/services', 'bookings_create', 'create'],
  ['GET', '/api/admin/bookings/catalog/parts', ['bookings_create', 'bookings_all'], 'view'],
  ['POST', '/api/admin/bookings/slot-availability', ['bookings_create', 'bookings_all'], 'view'],
  ['POST', '/api/admin/bookings/create-self', 'bookings_create', 'create'],
  ['POST', '/api/admin/bookings/create-self-group', 'bookings_create', 'create'],
  ['GET', '/api/admin/bookings/:id', BOOKING_VIEW, 'view'],
  ['POST', '/api/admin/bookings/:id/cancel', ['bookings_all', 'bookings_reassign', 'bookings_create'], 'refund'],
  ['POST', '/api/admin/bookings/:id/assign', BOOKING_ASSIGN, 'assign'],
  ['POST', '/api/admin/bookings/:id/broadcast', BOOKING_ASSIGN, 'assign'],
  ['POST', '/api/admin/bookings/:id/reschedule', 'bookings_all', 'edit'],
  ['GET', '/api/admin/bookings/:id/reschedule-slots', 'bookings_all', 'view'],
  ['POST', '/api/admin/bookings/:id/approve-cancel', 'bookings_all', 'approve'],
  ['POST', '/api/admin/bookings/:id/reject-cancel', 'bookings_all', 'approve'],
  ['GET', '/api/admin/bookings/:bookingId/bill', BOOKING_VIEW, 'view'],
  ['POST', '/api/admin/bookings/:bookingId/bill', 'bookings_all', 'process'],
  ['GET', '/api/admin/bookings/:id/manage', 'bookings_all', 'view'],
  ['GET', '/api/admin/bookings/:id/vendor-workers', 'bookings_all', 'view'],
  ['POST', '/api/admin/bookings/:id/accept', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/reject', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/cancel-accepted', 'bookings_all', 'refund'],
  ['POST', '/api/admin/bookings/:id/request-cancel', 'bookings_all', 'refund'],
  ['POST', '/api/admin/bookings/:id/reschedule/accept', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/reschedule/reject', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/assign-worker', 'bookings_all', 'assign'],
  ['PUT', '/api/admin/bookings/:id/status', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/notes', 'bookings_all', 'edit'],
  ['PUT', '/api/admin/bookings/:id/reconfirm', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/self/start', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/self/reached', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/self/visit/verify', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/self/complete', 'bookings_all', 'edit'],
  ['POST', '/api/admin/bookings/:id/self/payment/collect', 'bookings_all', 'process'],
  ['POST', '/api/admin/bookings/:id/self/addon-payment/collect-cash', 'bookings_all', 'process'],
  ['POST', '/api/admin/bookings/:id/pay-worker', 'bookings_all', 'process'],
  ['POST', '/api/admin/bookings/:id/approve-work', 'bookings_all', 'approve'],
  ['POST', '/api/admin/bookings/:id/reject-work', 'bookings_all', 'approve'],

  // ── payments, transactions, reports, commission ────────────────────
  ['GET', '/api/admin/payments/overview', PAYMENT_VIEW, 'view'],
  ['GET', '/api/admin/payments/reports', [...PAYMENT_VIEW, ...REPORT_VIEW], 'view'],
  ['GET', '/api/admin/payments/reports/gst', ['payments_gst', 'payments_taxes', 'payments_reports'], 'view'],
  ['GET', '/api/admin/payments/reports/tds', ['payments_taxes', 'payments_reports'], 'view'],
  ['GET', '/api/admin/payments/reports/cod', ['payments_reports', 'payments_overview'], 'view'],
  ['GET', '/api/admin/payments/reports/revenue-breakdown', ['payments_revenue', 'payments_reports', 'reports_revenue'], 'view'],
  ['GET', '/api/admin/payments/reports/monthly-promo', ['payments_reports', 'promos'], 'view'],
  ['GET', '/api/admin/transactions', [...PAYMENT_VIEW, 'bookings_all'], 'view'],
  ['GET', '/api/admin/transactions/stats', PAYMENT_VIEW, 'view'],
  ['GET', '/api/admin/transactions/earnings-breakdown', PAYMENT_VIEW, 'view'],
  ['GET', '/api/admin/transactions/gst-overview', ['payments_gst', 'payments_taxes', 'payments_overview'], 'view'],
  ['GET', '/api/admin/reports/export/excel', REPORT_VIEW, 'export'],
  ['GET', '/api/admin/reports/export/pdf', REPORT_VIEW, 'export'],
  ['GET', '/api/admin/reports/bookings', REPORT_VIEW, 'view'],
  ['GET', '/api/admin/reports/vendors', [...REPORT_VIEW, 'vendors_analytics'], 'view'],
  ['GET', '/api/admin/reports/workers', [...REPORT_VIEW, 'workers_analytics'], 'view'],
  ['GET', '/api/admin/reports/revenue', REPORT_VIEW, 'view'],
  ['GET', '/api/admin/reports/customers', [...REPORT_VIEW, 'users_analytics'], 'view'],
  ['GET', '/api/commissions/admin/summary', ['commission', 'payments_revenue'], 'view'],
  ['GET', '/api/commissions/admin/report', ['commission', 'payments_revenue'], 'view'],
  ['GET', '/api/commissions/admin/pending-dues', ['commission', 'settlements_dues'], 'view'],

  // ── settlements ────────────────────────────────────────────────────
  ['GET', '/api/admin/settlements/dashboard', SETTLEMENT_VIEW, 'view'],
  ['GET', '/api/admin/settlements/vendors', [...SETTLEMENT_VIEW, 'payments_overview', 'payments_taxes'], 'view'],
  ['GET', '/api/admin/settlements/vendors/:vendorId/ledger', SETTLEMENT_VIEW, 'view'],
  ['POST', '/api/admin/settlements/vendors/:vendorId/block', 'settlements_dues', 'suspend'],
  ['POST', '/api/admin/settlements/vendors/:vendorId/unblock', 'settlements_dues', 'suspend'],
  ['POST', '/api/admin/settlements/vendors/:vendorId/cash-limit', 'settlements_dues', 'configure'],
  ['POST', '/api/admin/settlements/vendors/:vendorId/clear-due', 'settlements_dues', 'process'],
  ['GET', '/api/admin/settlements/pending', SETTLEMENT_VIEW, 'view'],
  ['GET', '/api/admin/settlements/history', SETTLEMENT_VIEW, 'view'],
  ['POST', '/api/admin/settlements/:settlementId/approve', 'settlements_pending', 'approve'],
  ['POST', '/api/admin/settlements/:settlementId/reject', 'settlements_pending', 'approve'],
  ['GET', '/api/admin/settlements/withdrawals', SETTLEMENT_VIEW, 'view'],
  ['POST', '/api/admin/settlements/withdrawals/:withdrawalId/approve', 'settlements_withdrawals', 'approve'],
  ['POST', '/api/admin/settlements/withdrawals/:withdrawalId/reject', 'settlements_withdrawals', 'approve'],

  // ── settings & credit packages ─────────────────────────────────────
  ['GET', '/api/admin/settings', SETTINGS_READERS, 'view'],
  ['PUT', '/api/admin/settings', SETTINGS_READERS, 'SETTINGS'],
  ['POST', '/api/admin/developer/clear-data', SUPER, 'configure'],
  ['GET', '/api/admin/credit-packages/history', ['credit_packages', 'payments_gst'], 'view'],
  ['GET', '/api/admin/credit-packages', 'credit_packages', 'view'],
  ['POST', '/api/admin/credit-packages', 'credit_packages', 'create'],
  ['PUT', '/api/admin/credit-packages/:id', 'credit_packages', 'edit'],
  ['DELETE', '/api/admin/credit-packages/:id', 'credit_packages', 'delete'],

  // ── plans ──────────────────────────────────────────────────────────
  ['GET', '/api/admin/plans', SHARED, 'view'],
  ['GET', '/api/admin/plans/:id', SHARED, 'view'],
  ['POST', '/api/admin/plans', 'plans', 'create'],
  ['PUT', '/api/admin/plans/:id', 'plans', 'edit'],
  ['DELETE', '/api/admin/plans/:id', 'plans', 'delete'],

  // ── painting / image consultant / interior (Management) ────────────
  ['GET', '/api/admin/painting/:rest*', 'catalog', 'view'],
  // painting money rules live on the Settings page
  ['GET', '/api/admin/painting/payout-rules', ['settings', 'catalog'], 'view'],
  ['PUT', '/api/admin/painting/payout-rules', 'settings', 'configure'],
  ['POST', '/api/admin/painting/quotations/:id/approve', 'catalog', 'approve'],
  ['POST', '/api/admin/painting/quotations/:id/reject', 'catalog', 'approve'],
  ['POST', '/api/admin/painting/quotations/:id/request-revision', 'catalog', 'approve'],
  ['POST', '/api/admin/painting/quotations/:id/start-review', 'catalog', 'approve'],
  ['PUT', '/api/admin/painting/quotations/:id', 'catalog', 'approve'],
  ['DELETE', '/api/admin/painting/:rest*', 'catalog', 'delete'],
  ['POST', '/api/admin/painting/:rest*', 'catalog', 'edit'],
  ['PUT', '/api/admin/painting/:rest*', 'catalog', 'edit'],
  ['PATCH', '/api/admin/painting/:rest*', 'catalog', 'edit'],
  ['GET', '/api/admin/consultant-products', 'catalog', 'view'],
  ['POST', '/api/admin/consultant-products', 'catalog', 'create'],
  ['PUT', '/api/admin/consultant-products/reorder', 'catalog', 'edit'],
  ['GET', '/api/admin/consultant-products/:id', 'catalog', 'view'],
  ['PUT', '/api/admin/consultant-products/:id', 'catalog', 'edit'],
  ['DELETE', '/api/admin/consultant-products/:id', 'catalog', 'delete'],
  ['PATCH', '/api/admin/consultant-products/:id/status', 'catalog', 'edit'],
  ['GET', '/api/admin/consultant-pages/:categoryId', 'catalog', 'view'],
  ['PUT', '/api/admin/consultant-pages/:categoryId', 'catalog', 'edit'],
  ['PUT', '/api/admin/consultant-pages/:categoryId/consultant', 'catalog', 'edit'],
  ['PUT', '/api/admin/consultant-pricing/:categoryId/item', 'catalog', 'edit'],
  ['DELETE', '/api/admin/consultant-pricing/:categoryId/item', 'catalog', 'delete'],
  ['GET', '/api/admin/consultant-vendors', 'catalog', 'view'],
  ['GET', '/api/admin/interior-catalog/:rest*', 'catalog', 'view'],
  ['POST', '/api/admin/interior-catalog/:rest*', 'catalog', 'create'],
  ['PUT', '/api/admin/interior-catalog/:rest*', 'catalog', 'edit'],
  ['DELETE', '/api/admin/interior-catalog/:rest*', 'catalog', 'delete'],
  ['GET', '/api/admin/interior-banners', 'catalog', 'view'],
  ['POST', '/api/admin/interior-banners', 'catalog', 'create'],
  ['PUT', '/api/admin/interior-banners/:id', 'catalog', 'edit'],
  ['DELETE', '/api/admin/interior-banners/:id', 'catalog', 'delete'],
  ['GET', '/api/admin/interior-storefront-config', 'catalog', 'view'],
  ['PUT', '/api/admin/interior-storefront-config', 'catalog', 'edit'],

  // ── promotions ─────────────────────────────────────────────────────
  ['GET', '/api/admin/banners', 'offer_banners', 'view'],
  ['POST', '/api/admin/banners', 'offer_banners', 'create'],
  ['PUT', '/api/admin/banners/:id', 'offer_banners', 'edit'],
  ['DELETE', '/api/admin/banners/:id', 'offer_banners', 'delete'],
  ['GET', '/api/admin/promos/:rest*', 'promos', 'view'],
  ['GET', '/api/admin/promos', 'promos', 'view'],
  ['POST', '/api/admin/promos', 'promos', 'create'],
  ['PUT', '/api/admin/promos/:id', 'promos', 'edit'],
  ['DELETE', '/api/admin/promos/:id', 'promos', 'delete'],
  ['GET', '/api/admin/vouchers', 'vouchers', 'view'],
  ['POST', '/api/admin/vouchers', 'vouchers', 'create'],
  ['PUT', '/api/admin/vouchers/:id', 'vouchers', 'edit'],
  ['DELETE', '/api/admin/vouchers/:id', 'vouchers', 'delete'],
  ['POST', '/api/admin/notifications/:rest*', 'notifications', 'create'],
  ['GET', '/api/admin/notifications/:rest*', 'notifications', 'view'],
  ['DELETE', '/api/admin/notifications/:id', 'notifications', 'delete'],

  // ── support & reviews ──────────────────────────────────────────────
  ['GET', '/api/admin/reviews', 'reviews', 'view'],
  ['GET', '/api/admin/reviews/stats', 'reviews', 'view'],
  ['PATCH', '/api/admin/reviews/:id/status', 'reviews', 'edit'],
  ['GET', '/api/admin/support/dashboard-stats', SUPPORT, 'view'],
  ['GET', '/api/admin/support/agents', SUPPORT, 'view'],
  ['GET', '/api/admin/support/bookings/search', SUPPORT, 'view'],
  ['POST', '/api/admin/support/upload', SUPPORT, 'create'],
  ['GET', '/api/admin/support/tickets', SUPPORT, 'view'],
  ['GET', '/api/admin/support/users/search', SUPPORT, 'create'],
  ['POST', '/api/admin/support/tickets', SUPPORT, 'create'],
  ['GET', '/api/admin/support/tickets/:id', SUPPORT, 'view'],
  ['POST', '/api/admin/support/tickets/:id/reply', SUPPORT, 'edit'],
  ['PUT', '/api/admin/support/tickets/:id/status', SUPPORT, 'edit'],
  ['PUT', '/api/admin/support/tickets/:id/priority', SUPPORT, 'edit'],
  ['PUT', '/api/admin/support/tickets/:id/assign', SUPPORT, 'edit'],
  ['POST', '/api/admin/support/tickets/:id/internal-notes', SUPPORT, 'edit'],
  ['PUT', '/api/admin/support/tickets/:id/link-booking', SUPPORT, 'edit'],
  ['POST', '/api/admin/support/tickets/:id/rate', SUPPORT, 'edit'],
  ['GET', '/api/admin/help-categories', ['help_categories', ...SUPPORT], 'view'],
  ['POST', '/api/admin/help-categories', 'help_categories', 'create'],
  ['PUT', '/api/admin/help-categories/:id', 'help_categories', 'edit'],
  ['DELETE', '/api/admin/help-categories/:id', 'help_categories', 'delete'],
  ['GET', '/api/admin/sos/logs', 'sos', 'view'],
  ['PUT', '/api/admin/sos/:id/resolve', 'sos', 'edit'],
  ['GET', '/api/admin/training/stats', 'training', 'view'],
  ['GET', '/api/admin/training/videos', 'training', 'view'],
  ['POST', '/api/admin/training/videos', 'training', 'create'],
  ['PUT', '/api/admin/training/videos/:id', 'training', 'edit'],
  ['DELETE', '/api/admin/training/videos/:id', 'training', 'delete'],
  ['GET', '/api/admin/training/questions', 'training', 'view'],
  ['POST', '/api/admin/training/questions', 'training', 'create'],
  ['PUT', '/api/admin/training/questions/:id', 'training', 'edit'],
  ['DELETE', '/api/admin/training/questions/:id', 'training', 'delete'],
  ['GET', '/api/admin/training/attempts', 'training', 'view'],
  ['GET', '/api/admin/training/attempts/:vendorId', 'training', 'view'],
  ['POST', '/api/admin/training/assign/:vendorId', 'training', 'assign'],
  ['POST', '/api/admin/training/retrain-zone/:zoneId', 'training', 'assign'],
  ['POST', '/api/admin/training/freeze/:vendorId', 'training', 'suspend'],
  ['POST', '/api/admin/training/unfreeze/:vendorId', 'training', 'suspend'],

  // ── accounts & administration ──────────────────────────────────────
  ['GET', '/api/admin/deleted-accounts', 'deleted_accounts', 'view'],
  ['GET', '/api/admin/deleted-accounts/:role/:id/history', 'deleted_accounts', 'view'],
  ['DELETE', '/api/admin/deleted-accounts/:role/:id', SUPER, 'delete'],
  ['GET', '/api/admin/admins', SUPER, 'view'],
  ['POST', '/api/admin/admins', SUPER, 'create'],
  ['DELETE', '/api/admin/admins/:id', SUPER, 'delete'],
  ['PUT', '/api/admin/admins/:id/role', SUPER, 'edit'],
  ['PUT', '/api/admin/admins/:id/permissions', SUPER, 'edit'],
  ['PUT', '/api/admin/admins/:id', SUPER, 'edit'],
  ['PATCH', '/api/admin/admins/:id/status', SUPER, 'edit'],
  // ── maker-checker approvals: every admin; the controller limits each list ──
  ['GET', '/api/admin/approvals', SHARED, 'view'],
  ['GET', '/api/admin/approvals/count', SHARED, 'view'],
  ['GET', '/api/admin/approvals/:id', SHARED, 'view'],
  ['POST', '/api/admin/approvals/:id/approve', SHARED, 'approve'],
  ['POST', '/api/admin/approvals/:id/reject', SHARED, 'approve'],
  ['POST', '/api/admin/approvals/:id/cancel', SHARED, 'edit'],
  // ── activity logs & login history ──
  ['GET', '/api/admin/activity-logs', 'activity_logs', 'view'],
  ['GET', '/api/admin/activity-logs/admins', 'activity_logs', 'view'],
  ['GET', '/api/admin/activity-logs/people', 'activity_logs', 'view'],
  ['GET', '/api/admin/activity-logs/logins', 'activity_logs', 'view'],
  ['GET', '/api/admin/activity-logs/export', 'activity_logs', 'export'],
  ['GET', '/api/admin/activity-logs/logins/export', 'activity_logs', 'export'],
  ['POST', '/api/admin/activity-logs/ui-events', SHARED, 'view'], // every admin reports what they open / click
  ['GET', '/api/admin/roles/:rest*', SUPER, 'view'],
  ['GET', '/api/admin/roles', SUPER, 'view'],
  ['POST', '/api/admin/roles/:rest*', SUPER, 'create'],
  ['POST', '/api/admin/roles', SUPER, 'create'],
  ['PUT', '/api/admin/roles/:id', SUPER, 'edit'],
  ['PATCH', '/api/admin/roles/:id/status', SUPER, 'edit'],
  ['DELETE', '/api/admin/roles/:id', SUPER, 'delete'],
  // zone admins send proposals to the Super Admin (approval control); deciding them is Super Admin only
  ['GET', '/api/admin/city-admin-requests', SHARED, 'view'],
  ['GET', '/api/admin/city-admin-requests/pending-count', SUPER, 'view'],
  ['POST', '/api/admin/city-admin-requests', SHARED, 'create'],
  ['POST', '/api/admin/city-admin-requests/:id/approve', SUPER, 'approve'],
  ['POST', '/api/admin/city-admin-requests/:id/reject', SUPER, 'approve'],

  // ── stock (legacy module) ──────────────────────────────────────────
  ['GET', '/api/stock/admin/all', SUPER, 'view'],
  ['PUT', '/api/stock/admin/:requestId/status', SUPER, 'edit']
];

// "/a/:id/b" -> regex; ":rest*" matches the rest of the path
const toRegex = (path) => {
  const [base, rest] = path.split('/:rest*');
  const body = base.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '[^/]+');
  return new RegExp('^' + body + (rest !== undefined ? '(?:/.*)?' : '') + '/?$');
};

const COMPILED = RULES.map(([method, path, pages, action]) => ({ method, path, re: toRegex(path), pages, action }));

// Exact paths beat wildcard/param ones, so "/vendors/wallets" is not read as "/vendors/:id".
const specificity = (path) => (path.includes(':rest*') ? 0 : 1000) - (path.match(/:/g) || []).length * 10 + path.length / 1000;
COMPILED.sort((a, b) => specificity(b.path) - specificity(a.path));

const findRule = (method, path) => {
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/';
  return COMPILED.find((r) => r.method === method && r.re.test(clean)) || null;
};

module.exports = { RULES, SHARED, SUPER, findRule };
