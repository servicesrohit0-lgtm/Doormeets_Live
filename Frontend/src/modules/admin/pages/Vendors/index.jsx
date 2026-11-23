import React from 'react';
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiUsers, FiBriefcase, FiActivity, FiChevronRight, FiMapPin, FiAlertTriangle, FiUserPlus, FiUserCheck } from 'react-icons/fi';

// Import sub-components
import AllVendors from './AllVendors';
import VendorBookings from './VendorBookings';
import VendorAnalytics from './VendorAnalytics';
import IncentivesPage from './IncentivesPage';
import VendorsZone from '../VendorsZone';
import ManualAssignment from './ManualAssignment';
import PoliceVerification from './PoliceVerification';
import PartnerRegistration from './PartnerRegistration';
import Leaderboard from './Leaderboard';
import SignupVendors from './SignupVendors';
import ActiveVendors from './ActiveVendors';
import { FiShield, FiAward } from 'react-icons/fi';
import useAdminRole from '../../hooks/useAdminRole';

// Every tab here needs its OWN permission key checked — a Zone Admin who only has "Vendors"
// (view_vendors, the base module) checked should get just "All Vendors"; Manual Assignment,
// Vendor Bookings, etc. each require their own child permission to be explicitly granted (see
// AdminManagement's per-module checkboxes). Previously this component rendered every tab/route
// unconditionally, so a direct URL hit (e.g. /admin/vendors/manual) bypassed the sidebar's
// permission filtering entirely.
const ALL_TABS = [
  { name: 'All Vendors', path: '/admin/vendors/all', icon: FiUsers, perm: 'view_vendors_all' },
  { name: 'Signup Vendors', path: '/admin/vendors/signups', icon: FiUserPlus, perm: 'view_vendor_signups' },
  { name: 'Active Vendors', path: '/admin/vendors/active', icon: FiUserCheck, perm: 'view_vendor_active' },
  { name: 'Manual Assignment', path: '/admin/vendors/manual', icon: FiAlertTriangle, perm: 'view_vendors_manual' },
  { name: 'Vendor Bookings', path: '/admin/vendors/bookings', icon: FiBriefcase, perm: 'view_vendors_bookings' },
  { name: 'Vendor Analytics', path: '/admin/vendors/analytics', icon: FiActivity, perm: 'view_vendors_analytics' },
  { name: 'Incentives', path: '/admin/vendors/incentives', icon: FiAward, perm: 'view_vendors_incentives' },
  { name: 'Police Verification', path: '/admin/vendors/police-verification', icon: FiShield, perm: 'view_vendors_police' },
  { name: 'Partner Registration', path: '/admin/vendors/partner-registration', icon: FiUserCheck, perm: 'view_vendors_partner_registration' },
  { name: 'Leaderboard', path: '/admin/vendors/leaderboard', icon: FiAward, perm: 'view_vendor_leaderboard' },
];

const Vendors = () => {
  const location = useLocation();
  const { hasPermission } = useAdminRole();

  const navTabs = ALL_TABS.filter(tab => hasPermission(tab.perm));
  const allowed = (perm) => hasPermission(perm);
  const firstAllowedPath = navTabs[0]?.path || '/admin/vendors/all';

  const getPageTitle = () => {
    const currentTab = navTabs.find(tab => location.pathname === tab.path);
    return currentTab ? currentTab.name : 'Vendor Management';
  };

  return (
    <div className="space-y-6">
      {/* Tab Navigation header */}
      <div className="flex gap-2 border-b border-gray-200 dark:border-gray-800 pb-3 flex-wrap">
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = location.pathname === tab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-gray-150 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.name}
            </Link>
          );
        })}
      </div>

      {/* Page Content */}
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <Routes>
          <Route path="/" element={<Navigate to={firstAllowedPath.replace('/admin/vendors/', '')} replace />} />
          <Route path="all" element={allowed('view_vendors_all') ? <AllVendors /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="signups" element={allowed('view_vendor_signups') ? <SignupVendors /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="active" element={allowed('view_vendor_active') ? <ActiveVendors /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="manual" element={allowed('view_vendors_manual') ? <ManualAssignment /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="bookings" element={allowed('view_vendors_bookings') ? <VendorBookings /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="analytics" element={allowed('view_vendors_analytics') ? <VendorAnalytics /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="incentives" element={allowed('view_vendors_incentives') ? <IncentivesPage /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="police-verification" element={allowed('view_vendors_police') ? <PoliceVerification /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="partner-registration" element={allowed('view_vendors_partner_registration') ? <PartnerRegistration /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="leaderboard" element={allowed('view_vendor_leaderboard') ? <Leaderboard /> : <Navigate to={firstAllowedPath} replace />} />
        </Routes>
      </motion.div>
    </div>
  );
};

export default Vendors;
