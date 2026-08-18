/**
 * Admin-created bookings skip customer OTP (visit / payment / cash).
 * Regular user-created bookings must keep OTP checks unchanged.
 */
const isAdminNoOtpBooking = (booking) => !!(booking && booking.adminNoOtp);

const stripCustomerOtps = (booking) => {
  if (!booking || !isAdminNoOtpBooking(booking)) return booking;
  booking.visitOtp = undefined;
  booking.paymentOtp = undefined;
  booking.customerConfirmationOTP = undefined;
  booking.arrivalOTP = undefined;
  return booking;
};

module.exports = { isAdminNoOtpBooking, stripCustomerOtps };
