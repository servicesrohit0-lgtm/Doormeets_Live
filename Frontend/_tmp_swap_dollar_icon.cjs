const fs = require('fs');

const files = `src/modules/admin/pages/Bookings/BookingDetails.jsx
src/modules/admin/pages/PackageBased/index.jsx
src/modules/admin/pages/Painting/index.jsx
src/modules/admin/pages/Payments/PaymentOverview.jsx
src/modules/vendor/pages/Wallet/index.jsx
src/modules/vendor/pages/WithdrawalRequest/index.jsx
src/modules/vendor/pages/Profile/WorkerWallet.jsx
src/modules/admin/components/layout/AdminSidebar.jsx
src/modules/admin/pages/Vendors/index.jsx
src/modules/vendor/pages/BookingDetails/index.jsx
src/modules/admin/pages/Settings/index.jsx
src/modules/vendor/components/common/WorkCompletionModal.jsx
src/modules/vendor/components/bookings/BookingAlertModal.jsx
src/modules/user/pages/BookingDetails/index.jsx
src/modules/vendor/pages/BookingTimeline/index.jsx
src/modules/user/pages/BookingConfirmation/index.jsx
src/modules/vendor/components/common/CashCollectionModal.jsx
src/modules/user/pages/BookingTrack/index.jsx
src/modules/vendor/pages/PaintingConsultation/VendorQuoteWizard.jsx
src/modules/admin/pages/Painting/QuotationReview.jsx
src/modules/admin/pages/Painting/PaintingSettingsPage.jsx
src/modules/admin/pages/Notifications/index.jsx
src/modules/admin/pages/Payments/PaymentReports.jsx
src/modules/admin/pages/UserCategories/pages/LoyaltyPointsConfig.jsx
src/modules/admin/pages/Vendors/VendorAnalytics.jsx
src/modules/admin/pages/UserCategories/pages/TemplateCatalogManager.jsx
src/modules/admin/pages/Reports/RevenueReport.jsx
src/components/common/CashCollectionModal.jsx
src/modules/admin/pages/ShopOwners/AllShopOwners.jsx
src/modules/vendor/pages/Earnings/index.jsx
src/modules/admin/pages/DeletedAccounts/index.jsx
src/modules/admin/pages/Payments/WorkerPayments.jsx
src/modules/admin/pages/Painting/PaintingConfigPage.jsx
src/modules/admin/pages/Painting/PaintingQuotationsPage.jsx
src/modules/admin/pages/Users/ReferralSettings.jsx
src/modules/admin/pages/Dashboard/index.jsx
src/modules/admin/pages/Vendors/IncentivesPage.jsx
src/modules/admin/pages/Users/index.jsx
src/modules/admin/pages/Reports/index.jsx
src/modules/admin/pages/Commission/index.jsx
src/modules/vendor/pages/Wallet/SettlementRequest.jsx
src/modules/vendor/pages/Wallet/SettlementHistory.jsx
src/modules/vendor/components/common/WorkerPaymentModal.jsx
src/modules/user/components/booking/BidAlertModal.jsx
src/modules/admin/pages/Vendors/VendorPayments.jsx
src/modules/admin/pages/Users/UserAnalytics.jsx
src/modules/admin/pages/Users/Transactions.jsx
src/modules/admin/pages/Settlements/index.jsx
src/modules/admin/pages/Payments/VendorPayments.jsx
src/modules/admin/pages/Payments/UserPayments.jsx
src/modules/admin/pages/Payments/AdminRevenue.jsx`.split('\n').map(s => s.trim()).filter(Boolean);

let changed = 0, skipped = [];

for (const rel of files) {
  const path = rel;
  let src;
  try {
    src = fs.readFileSync(path, 'utf8');
  } catch (e) {
    skipped.push(rel + ' (read failed)');
    continue;
  }

  if (!/\bFiDollarSign\b/.test(src)) {
    skipped.push(rel + ' (no FiDollarSign found)');
    continue;
  }

  let out = src;

  // 1. Remove FiDollarSign from any react-icons/fi import list
  out = out.replace(/import\s*\{([^}]*)\}\s*from\s*(['"])react-icons\/fi\2;?/, (match, names, quote) => {
    const parts = names.split(',').map(s => s.trim()).filter(Boolean);
    const filtered = parts.filter(p => p !== 'FiDollarSign');
    if (filtered.length === parts.length) return match; // wasn't in this import (shouldn't happen)
    return `import { ${filtered.join(', ')} } from ${quote}react-icons/fi${quote};`;
  });

  // 2. Add FaRupeeSign to an existing react-icons/fa import, or insert a new import line
  if (/from\s*(['"])react-icons\/fa\1/.test(out)) {
    out = out.replace(/import\s*\{([^}]*)\}\s*from\s*(['"])react-icons\/fa\2;?/, (match, names, quote) => {
      const parts = names.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.includes('FaRupeeSign')) return match;
      parts.push('FaRupeeSign');
      return `import { ${parts.join(', ')} } from ${quote}react-icons/fa${quote};`;
    });
  } else {
    // Insert right after the react-icons/fi import line (now already stripped of FiDollarSign above)
    if (/from\s*(['"])react-icons\/fi\1/.test(out)) {
      out = out.replace(/(import\s*\{[^}]*\}\s*from\s*['"]react-icons\/fi['"];?\n)/, `$1import { FaRupeeSign } from 'react-icons/fa';\n`);
    } else {
      // Fallback: insert after the first import line in the file
      out = out.replace(/^(import[^\n]*\n)/, `$1import { FaRupeeSign } from 'react-icons/fa';\n`);
    }
  }

  // 3. Rename every remaining usage
  out = out.replace(/\bFiDollarSign\b/g, 'FaRupeeSign');

  if (out === src) {
    skipped.push(rel + ' (no change produced)');
    continue;
  }

  fs.writeFileSync(path, out, 'utf8');
  changed++;
}

console.log(`Changed: ${changed}`);
console.log('Skipped:', JSON.stringify(skipped, null, 2));
