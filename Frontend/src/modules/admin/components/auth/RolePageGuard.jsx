import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { FiLock } from 'react-icons/fi';
import useAdminRole from '../../hooks/useAdminRole';

// A booking opened from User Bookings, Vendor Bookings, Tracking etc. lives under /admin/bookings/:id,
// so any page that lists bookings may open its details (the API allows the same pages).
const BOOKING_DETAIL = /^\/admin\/bookings\/[a-f0-9]{24}\/?$/i;
const BOOKING_VIEW_PAGES = ['bookings_all', 'bookings_create', 'bookings_tracking', 'bookings_notifications', 'bookings_instant', 'bookings_reassign', 'users_bookings', 'vendors_bookings', 'vendors_manual'];

const NoAccess = ({ text }) => (
  <div className="flex flex-col items-center justify-center text-center py-24 px-6">
    <div className="w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center mb-4">
      <FiLock className="w-6 h-6 text-gray-500" />
    </div>
    <h2 className="text-lg font-bold text-gray-800">No access</h2>
    <p className="text-sm text-gray-500 mt-1 max-w-sm">{text}</p>
  </div>
);

/**
 * Roles & Permissions: keeps an admin with a Role on pages the role can view. Opening any other admin
 * page (e.g. by typing its URL) goes to the first page the role allows. Super Admins and admins without
 * a role are not affected. The server checks every API as well; this only keeps the screens tidy.
 */
const RolePageGuard = ({ children }) => {
  const { hasRole, access, catalog, can, currentPage, profileLoaded } = useAdminRole();
  const { pathname } = useLocation();

  if (!hasRole) return children;
  if (access?.roleActive === false) return profileLoaded ? <NoAccess text="Your role is inactive. Please contact the Super Admin." /> : null;

  const firstAllowed = (catalog || []).find((p) => !p.superOnly && can(p.id, 'view'));
  if (!firstAllowed) return profileLoaded ? <NoAccess text="Your role does not include any page yet. Please contact the Super Admin." /> : null;
  if (!currentPage) return children; // not a catalogued page (profile and similar)

  if (BOOKING_DETAIL.test(pathname) && BOOKING_VIEW_PAGES.some((id) => can(id, 'view'))) return children;

  const page = (catalog || []).find((p) => p.id === currentPage);
  const allowed = page && !page.superOnly && (can(currentPage, 'view') || (currentPage === 'bookings_create' && can(currentPage, 'create')));
  if (allowed) return children;

  // the saved profile may be older than a role change: decide only on the server's latest copy
  if (!profileLoaded) return null;

  const target = firstAllowed.routes[0];
  return target === pathname ? <NoAccess text="You do not have access to this page." /> : <Navigate to={target} replace />;
};

export default RolePageGuard;
