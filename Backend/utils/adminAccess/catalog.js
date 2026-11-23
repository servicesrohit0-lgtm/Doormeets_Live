/**
 * Admin Roles & Permissions — the permission catalog.
 *
 * One entry per real admin page (the Super Admin sidebar), with only the actions that page really has.
 * The role editor is drawn from this list, the API guard (./routeRules.js) checks against it and the old
 * permission keys the sidebar still reads are derived from it (legacyKeys), so all three always agree.
 *
 * superOnly pages are not offered in the role editor: their APIs are Super-Admin-only on the server.
 */

const ACTIONS = [
  { id: 'view', label: 'View' },
  { id: 'create', label: 'Create' },
  { id: 'edit', label: 'Edit' },
  { id: 'delete', label: 'Delete' },
  { id: 'assign', label: 'Assign' },
  { id: 'approve', label: 'Approve' },
  { id: 'export', label: 'Export' },
  { id: 'process', label: 'Process' },
  { id: 'configure', label: 'Configure' },
  { id: 'suspend', label: 'Suspend / Activate' },
  { id: 'refund', label: 'Cancel / Refund' }
];
const ACTION_IDS = ACTIONS.map((a) => a.id);

// group = sidebar section, parent = sidebar item, child = sidebar sub item (null when the item has none)
const PAGES = [
  // MAIN
  { id: 'dashboard', group: 'Main', parent: 'Dashboard', child: null, routes: ['/admin/dashboard'], actions: ['view'], legacyKeys: ['view_dashboard'] },

  // USER MANAGEMENT
  { id: 'users_all', group: 'User Management', parent: 'Users', child: 'All Users', routes: ['/admin/users/all'], actions: ['view', 'create', 'edit', 'delete', 'suspend', 'process', 'export'], hints: { process: 'Adjust customer wallet', create: 'Add a user / bulk upload' }, legacyKeys: ['view_users', 'view_users_all'] },
  { id: 'search_details', group: 'User Management', parent: 'Users', child: 'Search Details', routes: ['/admin/users/search-details'], actions: ['view'], hints: { view: 'Look up a user or vendor by phone' }, legacyKeys: ['view_users', 'view_search_details'] },
  { id: 'users_customers', group: 'User Management', parent: 'Users', child: 'All Customers', routes: ['/admin/users/customers'], actions: ['view', 'edit', 'delete', 'suspend', 'process', 'export'], hints: { process: 'Adjust customer wallet', edit: 'Edit profile' }, legacyKeys: ['view_users', 'view_users_customers'] },
  { id: 'call_plan', group: 'User Management', parent: 'Users', child: "Today's Calls", routes: ['/admin/users/call-plan'], actions: ['view', 'create', 'edit'], hints: { create: 'Upload a plan / add calls', edit: 'Mark calls done' }, legacyKeys: ['view_call_plan'] },
  { id: 'ivr_numbers', group: 'User Management', parent: 'Users', child: 'Agent Numbers', routes: ['/admin/users/ivr'], actions: ['view', 'create', 'edit', 'delete'], hints: { edit: 'Assign people to a number' }, legacyKeys: ['view_ivr_numbers'] },
  { id: 'crm_logs', group: 'System Management', parent: 'CRM Logs', child: null, routes: ['/admin/settings/crm-logs'], actions: ['view', 'export'], hints: { view: 'Calls and changes, for the zones this role manages' }, legacyKeys: ['view_crm_logs'] },
  { id: 'users_bookings', group: 'User Management', parent: 'Users', child: 'User Bookings', routes: ['/admin/users/bookings'], actions: ['view'], legacyKeys: ['view_users', 'view_users_bookings'] },
  { id: 'users_analytics', group: 'User Management', parent: 'Users', child: 'User Analytics', routes: ['/admin/users/analytics'], actions: ['view'], legacyKeys: ['view_users', 'view_users_analytics'] },
  { id: 'users_referrals', group: 'User Management', parent: 'Users', child: 'Referral Settings', routes: ['/admin/users/referrals'], actions: ['view', 'configure'], legacyKeys: ['view_users', 'view_users_referrals'] },

  // ZONE MANAGEMENT
  { id: 'zones', group: 'Zone Management', parent: 'Zone Management', child: null, routes: ['/admin/zone', '/admin/vendors-zone'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_zone_management'], superOnly: true },
  { id: 'heatmap', group: 'Zone Management', parent: 'Coverage Heatmap', child: null, routes: ['/admin/heatmap'], actions: ['view'], legacyKeys: ['view_heatmap'] },

  // VENDOR MANAGEMENT
  { id: 'vendors_all', group: 'Vendor Management', parent: 'Vendors', child: 'All Vendors', routes: ['/admin/vendors/all'], actions: ['view', 'create', 'edit', 'delete', 'approve', 'suspend', 'assign'], legacyKeys: ['view_vendors', 'view_vendors_all'] },
  { id: 'vendor_signups', group: 'Vendor Management', parent: 'Vendors', child: 'Signup Vendors', routes: ['/admin/vendors/signups'], actions: ['view', 'edit', 'export'], hints: { edit: 'Edit support details / assign to an IVR number' }, legacyKeys: ['view_vendor_signups'] },
  { id: 'vendor_active', group: 'Vendor Management', parent: 'Vendors', child: 'Active Vendors', routes: ['/admin/vendors/active'], actions: ['view', 'edit', 'export'], hints: { edit: 'Edit support details / assign to an IVR number' }, legacyKeys: ['view_vendor_active'] },
  { id: 'vendors_manual', group: 'Vendor Management', parent: 'Vendors', child: 'Manual Assignment', routes: ['/admin/vendors/manual'], actions: ['view', 'assign'], legacyKeys: ['view_vendors', 'view_vendors_manual'] },
  { id: 'vendors_bookings', group: 'Vendor Management', parent: 'Vendors', child: 'Vendor Bookings', routes: ['/admin/vendors/bookings'], actions: ['view'], legacyKeys: ['view_vendors', 'view_vendors_bookings'] },
  { id: 'vendors_analytics', group: 'Vendor Management', parent: 'Vendors', child: 'Vendor Analytics', routes: ['/admin/vendors/analytics'], actions: ['view'], legacyKeys: ['view_vendors', 'view_vendors_analytics'] },
  { id: 'vendors_police', group: 'Vendor Management', parent: 'Vendors', child: 'Police Verification', routes: ['/admin/vendors/police-verification'], actions: ['view', 'edit', 'approve', 'configure'], legacyKeys: ['view_vendors', 'view_vendors_police', 'view_police_verification'] },
  { id: 'vendors_partner_registration', group: 'Vendor Management', parent: 'Vendors', child: 'Partner Registration', routes: ['/admin/vendors/partner-registration'], actions: ['view', 'edit'], legacyKeys: ['view_vendors', 'view_vendors_partner_registration'] },
  { id: 'vendors_incentives', group: 'Vendor Management', parent: 'Vendors', child: 'Incentives', routes: ['/admin/vendors/incentives'], actions: ['view', 'create'], legacyKeys: ['view_vendors', 'view_vendors_incentives'] },
  { id: 'vendors_wallets', group: 'Vendor Management', parent: 'Vendors', child: 'Vendor Wallets', routes: ['/admin/vendor-wallets'], actions: ['view', 'process', 'suspend'], hints: { process: 'Adjust vendor wallet', suspend: 'Freeze / unfreeze wallet' }, legacyKeys: ['view_vendors', 'view_vendors_wallets'] },
  { id: 'vendor_leaderboard', group: 'Vendor Management', parent: 'Vendor Leaderboard', child: null, routes: ['/admin/vendors/leaderboard'], actions: ['view'], legacyKeys: ['view_vendor_leaderboard'] },
  { id: 'vendor_dashboard', group: 'Vendor Management', parent: 'Vendor Dashboard', child: 'Dashboard Management', routes: ['/admin/vendor-dashboard'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_vendor_dashboard'] },
  { id: 'vendor_subscriptions', group: 'Vendor Management', parent: 'Vendor Subscriptions', child: null, routes: ['/admin/vendor-subscriptions'], actions: ['view', 'create', 'edit', 'delete', 'assign'], legacyKeys: ['view_subscriptions'] },
  { id: 'vendor_requests', group: 'Vendor Management', parent: 'Vendor Requests', child: null, routes: ['/admin/vendor-requests'], actions: ['view', 'approve'], legacyKeys: ['view_vendor_requests'] },
  { id: 'vendor_offline', group: 'Vendor Management', parent: 'Vendor Offline Requests', child: null, routes: ['/admin/vendor-offline-requests'], actions: ['view', 'approve'], legacyKeys: ['view_vendor_offline_requests'] },
  { id: 'level_settings', group: 'Vendor Management', parent: 'Level Settings', child: null, routes: ['/admin/settings/levels'], actions: ['view', 'configure'], legacyKeys: ['view_level_settings'] },

  // WORKER MANAGEMENT
  { id: 'workers_all', group: 'Worker Management', parent: 'Workers', child: 'All Workers', routes: ['/admin/workers/all'], actions: ['view', 'create', 'edit', 'delete', 'approve', 'suspend'], legacyKeys: ['view_workers', 'view_workers_all'] },
  { id: 'workers_jobs', group: 'Worker Management', parent: 'Workers', child: 'Worker Jobs', routes: ['/admin/workers/jobs'], actions: ['view'], legacyKeys: ['view_workers', 'view_workers_jobs'] },
  { id: 'workers_analytics', group: 'Worker Management', parent: 'Workers', child: 'Worker Analytics', routes: ['/admin/workers/analytics'], actions: ['view'], legacyKeys: ['view_workers', 'view_workers_analytics'] },
  { id: 'workers_payments', group: 'Worker Management', parent: 'Workers', child: 'Worker Payments', routes: ['/admin/workers/payments'], actions: ['view', 'process'], legacyKeys: ['view_workers', 'view_workers_payments'] },

  // CENTRALIZED LIBRARY
  { id: 'addons', group: 'Centralized Library', parent: 'Add-on Library', child: 'Extra Services', routes: ['/admin/user-categories/vendor-services', '/admin/addon-library'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_vendor_services'] },

  // SHOP OWNER MANAGEMENT
  { id: 'shop_owners_all', group: 'Shop Owner Management', parent: 'Shop Owners', child: 'All Shop Owners', routes: ['/admin/shop-owners/all'], actions: ['view', 'create', 'suspend', 'process'], hints: { process: 'Adjust shop owner wallet' }, legacyKeys: ['view_shop_owners'] },
  { id: 'shop_referrals', group: 'Shop Owner Management', parent: 'Shop Owners', child: 'Referral Settings', routes: ['/admin/shop-owners/referrals'], actions: ['view', 'configure'], legacyKeys: ['view_shop_owners'] },

  // BOOKING MANAGEMENT
  { id: 'bookings_all', group: 'Booking Management', parent: 'Bookings', child: 'All Bookings', routes: ['/admin/bookings'], actions: ['view', 'edit', 'assign', 'approve', 'process', 'refund'], legacyKeys: ['view_bookings', 'view_bookings_all'] },
  { id: 'bookings_create', group: 'Booking Management', parent: 'Bookings', child: 'Create Booking', routes: ['/admin/bookings/create-self'], actions: ['view', 'create', 'assign', 'refund'], legacyKeys: ['view_bookings'] },
  { id: 'bookings_tracking', group: 'Booking Management', parent: 'Bookings', child: 'Booking Tracking', routes: ['/admin/bookings/tracking'], actions: ['view'], legacyKeys: ['view_bookings', 'view_bookings_tracking'] },
  { id: 'bookings_notifications', group: 'Booking Management', parent: 'Bookings', child: 'Booking Notifications', routes: ['/admin/bookings/notifications'], actions: ['view'], legacyKeys: ['view_bookings', 'view_bookings_notifications'] },
  { id: 'bookings_instant', group: 'Booking Management', parent: 'Bookings', child: 'Instant Booking', routes: ['/admin/bookings/instant'], actions: ['view', 'configure'], legacyKeys: ['view_bookings', 'view_bookings_instant'] },
  { id: 'bookings_reassign', group: 'Booking Management', parent: 'Bookings', child: 'Reassignments', routes: ['/admin/bookings/reassignments'], actions: ['view', 'assign', 'refund'], legacyKeys: ['view_bookings', 'view_bookings_reassignments'] },

  // FINANCIAL MANAGEMENT
  { id: 'payments_overview', group: 'Financial Management', parent: 'Payments', child: 'Payment Overview', routes: ['/admin/payments/overview'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_overview'] },
  { id: 'payments_taxes', group: 'Financial Management', parent: 'Payments', child: 'Tax Earnings', routes: ['/admin/payments/taxes'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_overview'] },
  { id: 'payments_gst', group: 'Financial Management', parent: 'Payments', child: 'GST Overview', routes: ['/admin/payments/gst'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_overview'] },
  { id: 'payments_users', group: 'Financial Management', parent: 'Payments', child: 'User Payments', routes: ['/admin/payments/users'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_users'] },
  { id: 'payments_workers', group: 'Financial Management', parent: 'Payments', child: 'Worker Payments', routes: ['/admin/payments/workers'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_workers'] },
  { id: 'payments_vendors', group: 'Financial Management', parent: 'Payments', child: 'Vendor Payments', routes: ['/admin/payments/vendors'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_vendors'] },
  { id: 'payments_revenue', group: 'Financial Management', parent: 'Payments', child: 'Admin Revenue', routes: ['/admin/payments/revenue'], actions: ['view'], legacyKeys: ['view_payments', 'view_payments_revenue'] },
  { id: 'payments_tds', group: 'Financial Management', parent: 'Payments', child: 'TDS', routes: ['/admin/payments/tds'], actions: ['view', 'export'], hints: { view: 'TDS withheld from vendors' }, legacyKeys: ['view_payments', 'view_payments_tds'] },
  { id: 'payments_reports', group: 'Financial Management', parent: 'Payments', child: 'Payment Reports', routes: ['/admin/payments/reports'], actions: ['view', 'export'], legacyKeys: ['view_payments', 'view_payments_reports', 'view_reports', 'view_reports_payments'] },
  { id: 'settlements_pending', group: 'Financial Management', parent: 'Settlements', child: 'Pending', routes: ['/admin/settlements/pending'], actions: ['view', 'approve'], legacyKeys: ['view_settlements'] },
  { id: 'settlements_withdrawals', group: 'Financial Management', parent: 'Settlements', child: 'Withdrawals', routes: ['/admin/settlements/withdrawals'], actions: ['view', 'approve'], legacyKeys: ['view_settlements'] },
  { id: 'settlements_dues', group: 'Financial Management', parent: 'Settlements', child: 'Vendors with Due', routes: ['/admin/settlements/vendors'], actions: ['view', 'process', 'suspend', 'configure'], legacyKeys: ['view_settlements'] },
  { id: 'settlements_history', group: 'Financial Management', parent: 'Settlements', child: 'History', routes: ['/admin/settlements/history'], actions: ['view'], legacyKeys: ['view_settlements'] },
  { id: 'financial_info', group: 'Financial Management', parent: 'Financial Info', child: null, routes: ['/admin/settings/financial'], actions: ['view', 'configure'], legacyKeys: ['view_financial_info'] },
  { id: 'credit_packages', group: 'Financial Management', parent: 'Credit Packages', child: null, routes: ['/admin/settings/credits'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_credit_packages'] },

  // CATALOG MANAGEMENT
  { id: 'home_main', group: 'Catalog Management', parent: 'Home Management', child: 'Banners & Categories', routes: ['/admin/user-categories/home'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_homepage'] },
  { id: 'home_interests', group: 'Catalog Management', parent: 'Home Management', child: 'Service Interests', routes: ['/admin/user-categories/category-interests'], actions: ['view'], legacyKeys: ['manage_homepage'] },
  { id: 'home_combined', group: 'Catalog Management', parent: 'Home Management', child: 'Combined Categories', routes: ['/admin/user-categories/combined-categories'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_homepage'] },
  { id: 'home_image_boxes', group: 'Catalog Management', parent: 'Home Management', child: 'Image Boxes', routes: ['/admin/user-categories/image-boxes'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_homepage'] },
  { id: 'home_vendor_privacy', group: 'Catalog Management', parent: 'Home Management', child: 'Vendor Privacy Policy', routes: ['/admin/user-categories/vendor-privacy-policy'], actions: ['view', 'edit'], legacyKeys: ['manage_homepage'] },
  { id: 'home_featured', group: 'Catalog Management', parent: 'Home Management', child: 'Top Brands & Featured', routes: ['/admin/user-categories/featured-sections'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_homepage'] },
  { id: 'home_popular', group: 'Catalog Management', parent: 'Home Management', child: 'Popular Services', routes: ['/admin/user-categories/popular-services'], actions: ['view', 'edit'], legacyKeys: ['manage_homepage'] },
  { id: 'home_professions', group: 'Catalog Management', parent: 'Home Management', child: 'Manage Professions', routes: ['/admin/user-categories/professions'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_homepage'] },
  { id: 'home_loyalty', group: 'Catalog Management', parent: 'Home Management', child: 'Loyalty Points Settings', routes: ['/admin/user-categories/loyalty-points'], actions: ['view', 'configure'], legacyKeys: ['manage_homepage'] },
  // The six service types (Minute based, Normal, Subscription, Image based, Painting, Multi Visit) share the
  // same category/service/pricing APIs, so they are one permission.
  { id: 'catalog', group: 'Catalog Management', parent: 'Management', child: null, routes: ['/admin/user-categories/templates', '/admin/user-categories/interior-storefront', '/admin/management', '/admin/user-categories'], actions: ['view', 'create', 'edit', 'delete', 'approve'], legacyKeys: ['propose_categories', 'view_painting'] },
  { id: 'package_based', group: 'Catalog Management', parent: 'Package based', child: null, routes: ['/admin/package-based'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_package_based'] },

  // BUSINESS & PROMOTIONS
  { id: 'offer_banners', group: 'Business & Promotions', parent: 'Offer Banners', child: null, routes: ['/admin/offer-banners'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_banners'] },
  { id: 'promos', group: 'Business & Promotions', parent: 'Promo Codes', child: null, routes: ['/admin/promos'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_promos'] },
  { id: 'vouchers', group: 'Business & Promotions', parent: 'Gift Vouchers', child: null, routes: ['/admin/vouchers'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['manage_gift_vouchers'] },
  { id: 'notifications', group: 'Business & Promotions', parent: 'Notifications', child: null, routes: ['/admin/notifications'], actions: ['view', 'create', 'delete'], legacyKeys: ['manage_notifications'] },
  { id: 'commission', group: 'Business & Promotions', parent: 'Commission', child: null, routes: ['/admin/commission'], actions: ['view', 'configure'], legacyKeys: ['view_commissions'] },
  { id: 'plans', group: 'Business & Promotions', parent: 'Plans', child: null, routes: ['/admin/plans'], actions: ['view', 'create', 'edit', 'delete', 'configure'], legacyKeys: ['manage_plans'] },

  // SUPPORT & REVIEWS
  { id: 'reviews', group: 'Support & Reviews', parent: 'Reviews', child: null, routes: ['/admin/reviews'], actions: ['view', 'edit'], legacyKeys: ['view_reviews'] },
  { id: 'training', group: 'Support & Reviews', parent: 'Training', child: null, routes: ['/admin/training'], actions: ['view', 'create', 'edit', 'delete', 'assign', 'suspend', 'configure'], legacyKeys: ['manage_training'] },
  { id: 'support', group: 'Support & Reviews', parent: 'Support', child: null, routes: ['/admin/support'], actions: ['view', 'create', 'edit'], legacyKeys: ['manage_support'] },
  { id: 'help_categories', group: 'Support & Reviews', parent: 'Help Categories', child: null, routes: ['/admin/help-categories'], actions: ['view', 'create', 'edit', 'delete'], legacyKeys: ['view_help_categories'] },
  { id: 'sos', group: 'Support & Reviews', parent: 'SOS Alerts', child: null, routes: ['/admin/sos-alerts'], actions: ['view', 'edit'], legacyKeys: ['view_sos_alerts'] },
  { id: 'user_tickets', group: 'Support & Reviews', parent: 'User Tickets', child: null, routes: ['/admin/settings/user-tickets'], actions: ['view', 'create', 'edit'], legacyKeys: ['view_user_tickets'] },

  // SYSTEM MANAGEMENT
  { id: 'reports_revenue', group: 'System Management', parent: 'Reports', child: 'Revenue Report', routes: ['/admin/reports/revenue'], actions: ['view', 'export'], legacyKeys: ['view_reports', 'view_reports_revenue'] },
  { id: 'reports_bookings', group: 'System Management', parent: 'Reports', child: 'Booking Report', routes: ['/admin/reports/bookings'], actions: ['view', 'export'], legacyKeys: ['view_reports', 'view_reports_bookings'] },
  { id: 'reports_tds', group: 'System Management', parent: 'Reports', child: 'TDS Report', routes: ['/admin/reports/tds'], actions: ['view', 'export'], hints: { view: 'TDS withheld from vendors' }, legacyKeys: ['view_reports', 'view_reports_tds'] },
  { id: 'settings', group: 'System Management', parent: 'Settings', child: null, routes: ['/admin/settings'], actions: ['view', 'configure'], legacyKeys: ['manage_settings'] },
  { id: 'admin_management', group: 'System Management', parent: 'Admin Management', child: null, routes: ['/admin/admin-management'], actions: ['view', 'create', 'edit', 'delete', 'approve'], legacyKeys: [], superOnly: true },
  // Phase 2: audit trail of admin changes and logins (who sees whose logs: activityLogController)
  { id: 'activity_logs', group: 'System Management', parent: 'Activity Logs', child: null, routes: ['/admin/activity-logs'], actions: ['view', 'export'], legacyKeys: [] },
  { id: 'dev_settings', group: 'System Management', parent: 'Dev Settings', child: null, routes: ['/admin/dev-settings'], actions: ['view', 'configure'], legacyKeys: ['manage_dev_settings'], superOnly: true },
  { id: 'deleted_accounts', group: 'System Management', parent: 'Deleted Accounts', child: null, routes: ['/admin/settings/deleted-accounts'], actions: ['view'], legacyKeys: ['view_deleted_accounts'] },

  // SITE CONTENT
  { id: 'about_page', group: 'Site Content', parent: 'About Page Content', child: null, routes: ['/admin/settings/about'], actions: ['view', 'configure'], legacyKeys: ['manage_about_page'] },
  { id: 'cancellation_policy', group: 'Site Content', parent: 'Cancellation Policy', child: null, routes: ['/admin/settings/cancellation-policy'], actions: ['view', 'configure'], legacyKeys: ['manage_cancellation_policy'] },
  { id: 'privacy', group: 'Site Content', parent: 'Privacy & Data', child: null, routes: ['/admin/settings/privacy'], actions: ['view', 'configure'], legacyKeys: ['manage_privacy_policy'] }
];

const PAGE_BY_ID = new Map(PAGES.map((p) => [p.id, p]));

// Keys of the shared Settings document, and which page(s) may change them (any one is enough).
// A key not listed here belongs to the System & Support "settings" page.
const SETTINGS_FIELD_PAGES = [
  // payment / storage secrets: Super Admin only (dev_settings is never given to a role)
  [/^(razorpay[A-Z].*|cloudinary[A-Z].*|storageProvider|reviewerKudwaZoneEnabled)$/, ['dev_settings']],
  [/^(serviceGstPercentage|vendorCashLimit|walletCreditValue|maxWalletUsagePercentage|vendorTaxRatesByType|company[A-Z].*|invoicePrefix|sacCode|platformSacCode|partnerInvoicePrefix|invoiceTitle|partnerInvoiceTitle)$/, ['financial_info']],
  [/^(isInstantBookingEnabled|instantBooking[A-Z].*|showArrivalTime)$/, ['bookings_instant', 'settings']],
  [/^userPlanPageConfig$/, ['plans']],
  [/^aboutPageConfig$/, ['about_page']],
  [/^cancellationPageConfig$/, ['cancellation_policy']],
  [/^(privacyPolicy|termsAndConditions)$/, ['privacy']],
  [/^levelConfig$/, ['level_settings']],
  [/^(referralRewardReferrer|referralRewardReferee)$/, ['users_referrals']],
  [/^shopReferral[A-Z].*$/, ['users_referrals', 'shop_referrals']],
  [/^(mcqTimeLimitMinutes|mcqMinScoreL1|mcqMinScoreL2)$/, ['training', 'settings']],
  [/^loyaltyPoints[A-Z].*$/, ['home_loyalty']],
  [/^(commissionRates|platformFeeRates|commissionPercentage)$/, ['commission']],
  [/^tds(Withdrawal)?Percentage$/, ['commission', 'financial_info', 'settings']],
  [/^policeVerificationDays$/, ['vendors_police']]
];
const pagesForSettingsField = (key) => {
  const hit = SETTINGS_FIELD_PAGES.find(([re]) => re.test(key));
  return hit ? hit[1] : ['settings'];
};

module.exports = { ACTIONS, ACTION_IDS, PAGES, PAGE_BY_ID, pagesForSettingsField };
