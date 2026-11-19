import React from 'react';
import { Routes, Route, Navigate, useLocation, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiUsers, FiUserCheck, FiShoppingBag, FiActivity, FiPhoneCall, FiPhone, FiSearch } from 'react-icons/fi';
import { FaRupeeSign } from 'react-icons/fa';

// Import sub-components
// Import sub-components
import AllUsers from './AllUsers';
import AllCustomers from './AllCustomers';
import CallPlan from './CallPlan';
import IvrNumbers from './IvrNumbers';
import UserBookings from './UserBookings';
import UserAnalytics from './UserAnalytics';
import ReferralSettings from './ReferralSettings';
import SearchDetails from './SearchDetails';
import useAdminRole from '../../hooks/useAdminRole';

// Same fix as Vendors/index.jsx — each tab/route needs its own child permission checked;
// checking just "Users" (view_users) no longer auto-grants these sub-pages, and a direct URL
// hit must be blocked too, not just the tab link hidden.
const ALL_TABS = [
  { name: 'All Users', path: '/admin/users/all', icon: FiUsers, perm: 'view_users_all' },
  { name: 'Search Details', path: '/admin/users/search-details', icon: FiSearch, perm: 'view_search_details' },
  { name: 'All Customers', path: '/admin/users/customers', icon: FiUserCheck, perm: 'view_users_customers' },
  { name: "Today's Calls", path: '/admin/users/call-plan', icon: FiPhoneCall, perm: 'view_call_plan' },
  { name: 'Agent Numbers', path: '/admin/users/ivr', icon: FiPhone, perm: 'view_ivr_numbers' },
  { name: 'User Bookings', path: '/admin/users/bookings', icon: FiShoppingBag, perm: 'view_users_bookings' },
  { name: 'User Analytics', path: '/admin/users/analytics', icon: FiActivity, perm: 'view_users_analytics' },
  { name: 'Referral Settings', path: '/admin/users/referrals', icon: FaRupeeSign, perm: 'view_users_referrals' },
];

const Users = () => {
  const location = useLocation();
  const { hasPermission } = useAdminRole();

  const navTabs = ALL_TABS.filter(tab => hasPermission(tab.perm));
  const allowed = (perm) => hasPermission(perm);
  const firstAllowedPath = navTabs[0]?.path || '/admin/users/all';

  const getPageTitle = () => {
    const currentTab = navTabs.find(tab => location.pathname === tab.path);
    return currentTab ? currentTab.name : 'User Management';
  };

  return (
    <div className="space-y-6">
      {/* Content Area */}
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <Routes>
          <Route path="/" element={<Navigate to={firstAllowedPath.replace('/admin/users/', '')} replace />} />
          <Route path="all" element={allowed('view_users_all') ? <AllUsers /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="search-details" element={allowed('view_search_details') ? <SearchDetails /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="customers" element={allowed('view_users_customers') ? <AllCustomers /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="call-plan" element={allowed('view_call_plan') ? <CallPlan /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="ivr" element={allowed('view_ivr_numbers') ? <IvrNumbers /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="crm-logs" element={<Navigate to="/admin/settings/crm-logs" replace />} />
          <Route path="bookings" element={allowed('view_users_bookings') ? <UserBookings /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="analytics" element={allowed('view_users_analytics') ? <UserAnalytics /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="referrals" element={allowed('view_users_referrals') ? <ReferralSettings /> : <Navigate to={firstAllowedPath} replace />} />
          <Route path="*" element={<Navigate to={firstAllowedPath} replace />} />
        </Routes>
      </motion.div>
    </div>
  );
};

export default Users;
