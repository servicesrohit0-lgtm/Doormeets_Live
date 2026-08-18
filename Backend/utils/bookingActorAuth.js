const { USER_ROLES } = require('./constants');

const isAdminRole = (req) => {
  const role = req.userRole || req.user?.role;
  return role === USER_ROLES.ADMIN || role === 'super_admin' || role === 'admin' || role === 'ADMIN';
};

const isWorkerRole = (req) => {
  return req.userRole === USER_ROLES.WORKER || req.user?.role === USER_ROLES.WORKER;
};

/**
 * Vendor bill + booking bill endpoints: vendor, assigned worker, or admin.
 */
const canAccessBookingBill = (req, booking) => {
  if (!booking?.vendorId) return false;
  if (isAdminRole(req)) return true;

  const isVendorAuth =
    booking.vendorId.toString() === req.user.id &&
    req.userRole === USER_ROLES.VENDOR;

  const isWorkerAuth =
    booking.workerId &&
    booking.workerId.toString() === req.user.id &&
    isWorkerRole(req);

  return isVendorAuth || isWorkerAuth;
};

module.exports = {
  isAdminRole,
  isWorkerRole,
  canAccessBookingBill
};
