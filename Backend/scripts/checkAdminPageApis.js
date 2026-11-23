/**
 * Roles & Permissions safety net #2: for every page in the permission catalog, finds the admin APIs its
 * screen calls (the page file, everything it imports, and the service functions it uses) and checks that
 * a role holding that page's rights would be allowed to make each call. Also checks the admin layout
 * (header, sidebar) only calls APIs every admin may use.
 *
 *   node scripts/checkAdminPageApis.js      (exit code 1 when a page would get a 403 from its own APIs)
 */
const fs = require('fs');
const path = require('path');
const { findRule, SHARED, SUPER } = require('../utils/adminAccess/routeRules');
const { PAGE_BY_ID } = require('../utils/adminAccess/catalog');

const SRC = path.join(__dirname, '..', '..', 'Frontend', 'src');
const P = (f) => path.join(SRC, 'modules', 'admin', 'pages', f);

const ENTRIES = {
  dashboard: ['Dashboard'],
  users_all: ['Users/AllUsers'], users_bookings: ['Users/UserBookings'], users_analytics: ['Users/UserAnalytics'], users_referrals: ['Users/ReferralSettings'],
  heatmap: ['Heatmap'],
  vendors_all: ['Vendors/AllVendors'], vendors_manual: ['Vendors/ManualAssignment'], vendors_bookings: ['Vendors/VendorBookings'], vendors_analytics: ['Vendors/VendorAnalytics'],
  vendors_police: ['Vendors/PoliceVerification'], vendors_partner_registration: ['Vendors/PartnerRegistration'], vendors_incentives: ['Vendors/IncentivesPage'], vendors_wallets: ['VendorWallets'], vendor_leaderboard: ['Vendors/Leaderboard'],
  vendor_dashboard: ['VendorDashboard'], vendor_subscriptions: ['VendorSubscriptions/SubscriptionManagement'], vendor_requests: ['VendorRequests'], vendor_offline: ['VendorOfflineRequests'],
  level_settings: ['Settings/LevelSettings'],
  workers_all: ['Workers/AllWorkers'], workers_jobs: ['Workers/WorkerJobs'], workers_analytics: ['Workers/WorkerAnalytics'], workers_payments: ['Payments/WorkerPayments'],
  addons: ['UserCategories/pages/VendorServicesPage'],
  shop_owners_all: ['ShopOwners/AllShopOwners'], shop_referrals: ['ShopOwners/ShopReferralSettings'],
  bookings_all: ['Bookings/index', 'Bookings/BookingDetails', 'Bookings/BookingManage', 'Bookings/AdminAssignWorker'],
  bookings_create: ['Bookings/AdminCreateSelfBooking', 'Bookings/AdminCreateSelfCart', 'Bookings/AdminCreateSelfCheckout'],
  bookings_tracking: ['Bookings/Tracking'], bookings_notifications: ['Bookings/BookingNotifications'], bookings_instant: ['Bookings/InstantBookingSettings'], bookings_reassign: ['Bookings/Reassignments'],
  payments_overview: ['Payments/PaymentOverview'], payments_taxes: ['Payments/PaymentOverview'], payments_gst: ['Payments/GstOverview'], payments_users: ['Payments/UserPayments'],
  payments_workers: ['Payments/WorkerPayments'], payments_vendors: ['Payments/VendorPayments'], payments_revenue: ['Payments/AdminRevenue'], payments_reports: ['Payments/PaymentReports'],
  settlements_pending: ['Settlements'], settlements_withdrawals: ['Settlements'], settlements_dues: ['Settlements'], settlements_history: ['Settlements'],
  financial_info: ['Settings/FinancialInfo'], credit_packages: ['Settings/CreditPackagesPage'],
  home_main: ['UserCategories/pages/HomePage'], home_interests: ['UserCategories/pages/CategoryInterestsPage'], home_combined: ['UserCategories/pages/CombinedCategoriesPage'],
  home_image_boxes: ['UserCategories/pages/ImageBoxesPage'], home_vendor_privacy: ['UserCategories/pages/VendorPrivacyPolicyPage'], home_featured: ['Services/FeaturedSectionsManager'],
  home_popular: ['UserCategories/pages/PopularServicesPage'], home_professions: ['UserCategories/pages/ProfessionsPage'], home_loyalty: ['UserCategories/pages/LoyaltyPointsConfig'],
  catalog: ['UserCategories/pages/TemplateCatalogManager', 'UserCategories/pages/CategoriesPage', 'UserCategories/pages/ServicesPage', 'UserCategories/pages/SubCategoriesPage', 'UserCategories/pages/BrandsPage', 'UserCategories/pages/VendorPartsPage', 'UserCategories/pages/InteriorStorefrontPage'],
  package_based: ['PackageBased'], offer_banners: ['OfferBanners'], promos: ['PromoManagement'], vouchers: ['VoucherManagement'], notifications: ['Notifications'],
  commission: ['Commission'], plans: ['Plans/Plans'], reviews: ['Reviews'], training: ['Training'], support: ['Support/index'], help_categories: ['HelpCategories'],
  sos: ['SOSAlerts'], user_tickets: ['Settings/UserTicketsSettings'],
  reports_revenue: ['Reports/index', 'Reports/RevenueReport'], reports_bookings: ['Reports/index', 'Reports/BookingReport'],
  settings: ['Settings/index'], deleted_accounts: ['Settings/DeletedAccountsPage'],
  about_page: ['Settings/AboutPageSettings'], cancellation_policy: ['Settings/CancellationPolicySettings'], privacy: ['Settings/PrivacySettings'],
  activity_logs: ['ActivityLogs']
};
// AdminLayout's "Approve Cancel" toast button is shown only with can('bookings_all', 'approve').
const LAYOUT_GATED = ['POST /api/admin/bookings/x1/approve-cancel'];
const LAYOUT = ['components/layout/AdminLayout', 'components/layout/AdminHeader', 'components/layout/AdminSidebar'].map((f) => path.join(SRC, 'modules', 'admin', f));

const EXT = ['', '.jsx', '.js', '/index.jsx', '/index.js'];
const resolveFile = (base) => EXT.map((e) => base + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
const read = (f) => fs.readFileSync(f, 'utf8');

// "/admin/x/${id}" -> "/api/admin/x/x1"; anything after a query-building ${...} is dropped
const normUrl = (u) => {
  let s = u.split('?')[0];
  s = s.replace(/\$\{[^{}`]*\}(?=\/|$)/g, 'x1');
  if (s.includes('${')) s = s.slice(0, s.indexOf('${'));
  if (!s.startsWith('/')) return null;
  if (s.startsWith('/api/')) s = s.slice(4);
  if (!/^\/(admin|commissions\/admin|notifications\/admin|stock\/admin)/.test(s)) return null; // /api/upload is open to every logged-in role
  return '/api' + s.replace(/\/+$/, '');
};
const CALL_RE = /\b(?:api|axios|adminApi|http|instance)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*([`'"])((?:(?!\2).)*)\2/g;
const callsIn = (text) => {
  const out = [];
  let m;
  CALL_RE.lastIndex = 0;
  while ((m = CALL_RE.exec(text))) { const url = normUrl(m[3]); if (url) out.push({ method: m[1].toUpperCase(), url }); }
  return out;
};

const matchBrace = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') { depth -= 1; if (depth === 0) return i; }
  }
  return text.length;
};
const splitMethods = (body) => {
  const out = {};
  const re = /(?:^|[\n,{])\s*(?:async\s+)?([A-Za-z_]\w*)\s*(?::\s*(?:async\s*)?(?:function\s*)?\(|\([^)]*\)\s*\{)/g;
  const marks = [];
  let m;
  while ((m = re.exec(body))) marks.push({ name: m[1], at: m.index });
  marks.forEach((mk, i) => {
    const c = callsIn(body.slice(mk.at, i + 1 < marks.length ? marks[i + 1].at : body.length));
    if (c.length) out[mk.name] = (out[mk.name] || []).concat(c);
  });
  return out;
};

// service file -> { objects: {Name: {method: calls}}, functions: {name: calls}, defaultName }
const serviceCache = new Map();
const serviceInfo = (file) => {
  if (serviceCache.has(file)) return serviceCache.get(file);
  const text = read(file);
  const info = { objects: {}, functions: {}, defaultName: null };
  const objRe = /(?:export\s+)?const\s+([A-Za-z_]\w*)\s*=\s*\{/g;
  let m;
  const taken = [];
  while ((m = objRe.exec(text))) {
    const open = text.indexOf('{', m.index + m[0].length - 1);
    const close = matchBrace(text, open);
    info.objects[m[1]] = splitMethods(text.slice(open + 1, close));
    taken.push([open, close]);
  }
  const fnRe = /(?:export\s+)?(?:const\s+([A-Za-z_]\w*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_]\w*)\s*=>|(?:async\s+)?function\s+([A-Za-z_]\w*)\s*\()/g;
  while ((m = fnRe.exec(text))) {
    if (taken.some(([a, b]) => m.index > a && m.index < b)) continue;
    const name = m[1] || m[2];
    const open = text.indexOf('{', m.index + m[0].length);
    const close = open > -1 ? matchBrace(text, open) : m.index + m[0].length;
    const c = callsIn(text.slice(m.index, close + 1));
    if (c.length) info.functions[name] = c;
  }
  const d = text.match(/export\s+default\s+([A-Za-z_]\w*)/);
  if (d) info.defaultName = d[1];
  serviceCache.set(file, info);
  return info;
};
const isServiceFile = (f) => /[\\/]services[\\/]/.test(f) || /cloudinaryUpload\.js$/.test(f);

const callsFromServiceImport = (text, clause, target) => {
  const info = serviceInfo(target);
  const calls = [];
  const useObj = (local, obj) => Object.entries(info.objects[obj] || {}).forEach(([meth, list]) => {
    if (new RegExp('\\b' + local + '\\s*\\.\\s*' + meth + '\\s*\\(').test(text)) list.forEach((c) => calls.push({ ...c, from: `${path.relative(SRC, target)}#${obj}.${meth}` }));
  });
  const useFn = (local, fn) => (info.functions[fn] || []).forEach((c) => {
    if (new RegExp('\\b' + local + '\\s*\\(').test(text)) calls.push({ ...c, from: `${path.relative(SRC, target)}#${fn}` });
  });
  const clauseStr = (clause || '').trim();
  const def = clauseStr.match(/^([A-Za-z_]\w*)/);
  if (def && info.defaultName) { useObj(def[1], info.defaultName); useFn(def[1], info.defaultName); }
  const named = clauseStr.match(/\{([^}]*)\}/);
  if (named) named[1].split(',').map((x) => x.trim()).filter(Boolean).forEach((part) => {
    const [orig, alias] = part.split(/\s+as\s+/).map((x) => x.trim());
    const local = alias || orig;
    if (orig === 'default' && info.defaultName) { useObj(local, info.defaultName); useFn(local, info.defaultName); return; }
    useObj(local, orig);
    useFn(local, orig);
  });
  // dynamic import: const { x } = await import('...')
  if (!clauseStr) {
    Object.keys(info.objects).forEach((obj) => useObj(obj, obj));
    Object.keys(info.functions).forEach((fn) => useFn(fn, fn));
    if (info.defaultName) Object.keys(info.objects[info.defaultName] || {}).length && useObj('default', info.defaultName);
  }
  return calls;
};

const collect = (entryFiles) => {
  const seen = new Set();
  const calls = [];
  const visit = (file) => {
    if (!file || seen.has(file)) return;
    seen.add(file);
    const text = read(file);
    calls.push(...callsIn(text).map((c) => ({ ...c, from: path.relative(SRC, file) })));
    const importRe = /import\s+([\w{}\s,*$]+?)\s+from\s+['"](\.{1,2}\/[^'"]+)['"]|import\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
    let m;
    while ((m = importRe.exec(text))) {
      const spec = m[2] || m[3];
      const target = resolveFile(path.resolve(path.dirname(file), spec));
      if (!target) continue;
      if (isServiceFile(target)) calls.push(...callsFromServiceImport(text, m[1] || '', target));
      else if (/\.(jsx?|tsx?)$/.test(target)) visit(target);
    }
  };
  entryFiles.forEach(visit);
  return calls;
};

// Calls the scan finds but that a role admin never makes (reason given), or that have no backend route.
const IGNORE = {
  '*': ['GET /api/admin/settings/general'], // no such backend route (fails the same way for everyone)
  // Settings hub: these sections open only from cards shown to the Super Admin
  settings: ['GET /api/admin/support/tickets', 'GET /api/admin/support/tickets/x1', 'POST /api/admin/support/tickets/x1/reply', 'PUT /api/admin/support/tickets/x1/status',
    'GET /api/admin/support/users/search', 'POST /api/admin/support/tickets', 'GET /api/admin/deleted-accounts', 'GET /api/admin/deleted-accounts/x1/x1/history',
    'GET /api/admin/credit-packages/history', 'GET /api/admin/credit-packages', 'PUT /api/admin/credit-packages/x1', 'POST /api/admin/credit-packages', 'DELETE /api/admin/credit-packages/x1']
};
// Settlements is one screen with a tab per sidebar item; each tab shows only its own buttons, each behind
// that tab's own right (can('settlements_*', ...)), so a tab never offers another tab's action.
const SETTLEMENT_ACTIONS = {
  settlements_pending: ['POST /api/admin/settlements/x1/approve', 'POST /api/admin/settlements/x1/reject'],
  settlements_withdrawals: ['POST /api/admin/settlements/withdrawals/x1/approve', 'POST /api/admin/settlements/withdrawals/x1/reject'],
  settlements_dues: ['POST /api/admin/settlements/vendors/x1/block', 'POST /api/admin/settlements/vendors/x1/unblock', 'POST /api/admin/settlements/vendors/x1/cash-limit', 'POST /api/admin/settlements/vendors/x1/clear-due']
};
Object.keys(SETTLEMENT_ACTIONS).concat('settlements_history').forEach((page) => {
  IGNORE[page] = Object.entries(SETTLEMENT_ACTIONS).filter(([owner]) => owner !== page).flatMap(([, list]) => list);
});
const ignored = (pageId, key) => (IGNORE['*'] || []).includes(key) || (IGNORE[pageId] || []).includes(key);

let problems = 0;
const report = [];
Object.entries(ENTRIES).forEach(([pageId, entries]) => {
  const page = PAGE_BY_ID.get(pageId);
  if (!page) { report.push(`UNKNOWN PAGE ${pageId}`); problems += 1; return; }
  const files = entries.map((e) => resolveFile(P(e))).filter(Boolean);
  if (files.length !== entries.length) { report.push(`MISSING FILE for ${pageId}: ${entries.join(', ')}`); problems += 1; }
  const seen = new Set();
  collect(files).forEach((c) => {
    const key = `${c.method} ${c.url}`;
    if (seen.has(key) || ignored(pageId, key)) return;
    seen.add(key);
    const rule = findRule(c.method, c.url);
    if (!rule) { problems += 1; return report.push(`NO RULE    [${pageId}] ${key}   <- ${c.from}`); }
    if (rule.pages === SHARED || rule.pages === SUPER) return;
    const pages = Array.isArray(rule.pages) ? rule.pages : [rule.pages];
    const action = rule.action === 'SETTINGS' ? 'configure' : rule.action;
    if (!pages.includes(pageId)) { problems += 1; return report.push(`NOT ALLOWED [${pageId}] ${key} needs ${action} on [${pages.join(', ')}]   <- ${c.from}`); }
    if (!page.actions.includes(action)) { problems += 1; report.push(`NO ACTION  [${pageId}] ${key} needs "${action}" which ${pageId} does not offer   <- ${c.from}`); }
  });
});

const layoutCalls = collect(LAYOUT.map((f) => resolveFile(f)).filter(Boolean));
new Set(layoutCalls.map((c) => `${c.method} ${c.url}`)).forEach((key) => {
  if (LAYOUT_GATED.includes(key)) return;
  const [method, url] = key.split(' ');
  const rule = findRule(method, url);
  if (!rule || (rule.pages !== SHARED && rule.pages !== SUPER)) { problems += 1; report.push(`LAYOUT     ${key} is called for every admin but needs ${rule ? `${rule.action} on [${[].concat(rule.pages).join(', ')}]` : 'a rule'}`); }
});

console.log(`pages checked: ${Object.keys(ENTRIES).length}, problems: ${problems}`);
report.forEach((r) => console.log('  ' + r));
process.exit(problems ? 1 : 0);
