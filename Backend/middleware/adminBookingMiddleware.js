const Booking = require('../models/Booking');
const { USER_ROLES } = require('../utils/constants');

const isAdminRole = (req) => {
  const role = req.userRole || req.user?.role;
  return role === USER_ROLES.ADMIN || role === 'super_admin' || role === 'admin' || role === 'ADMIN';
};

/**
 * Lets admin call vendor booking handlers unchanged by impersonating the
 * booking's assigned vendor on req.user.id for the duration of the request.
 */
const adminAsBookingVendor = async (req, res, next) => {
  if (!isAdminRole(req)) {
    return next();
  }

  try {
    const bookingId = req.params.id || req.params.bookingId;
    if (!bookingId) {
      return res.status(400).json({ success: false, message: 'Booking ID is required' });
    }

    const booking = await Booking.findById(bookingId).select('vendorId').lean();
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (!booking.vendorId) {
      return res.status(400).json({
        success: false,
        message: 'Assign a vendor to this booking before managing it'
      });
    }

    const vendorId = booking.vendorId.toString();
    req.adminBookingOverride = true;
    req.actingVendorId = vendorId;
    req._adminOriginalUser = req.user;

    if (req.user) {
      req.user.id = vendorId;
      req.user._id = booking.vendorId;
    }

    next();
  } catch (error) {
    console.error('adminAsBookingVendor error:', error);
    res.status(500).json({ success: false, message: 'Failed to prepare booking context' });
  }
};

module.exports = {
  isAdminRole,
  adminAsBookingVendor
};
