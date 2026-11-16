import React from 'react';
import { Navigate } from 'react-router-dom';

/**
 * Clean Consolidation:
 * All ticket management (Customers, Vendors, Workers) is now unified
 * under the single comprehensive Helpdesk at `/admin/support`.
 * Any request to this legacy URL is automatically redirected.
 */
const UserTicketsSettings = () => {
  return <Navigate to="/admin/support" replace />;
};

export default UserTicketsSettings;
