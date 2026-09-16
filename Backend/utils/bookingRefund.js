const { PAYMENT_STATUS } = require('./constants');

/**
 * Credits a booking's own money back to the customer's wallet and logs the ledger entry.
 *
 * Deliberately scoped to ONE booking's `finalAmount`. Bookings created together by a
 * multi-category checkout share a payment but never share money: cancelling the Electrician
 * booking must return the Electrician amount and leave a Carpenter booking that is still running
 * completely untouched. Because every booking already carries its own finalAmount, that falls out
 * of refunding per booking rather than per payment.
 *
 * Extracted from userBookingController.cancelBooking so the "no vendor could be found after the
 * customer already paid" path refunds through exactly the same code rather than a second,
 * drifting copy of it. Mutates `booking.paymentStatus` in memory; the caller decides when to save.
 *
 * @returns {Promise<number>} the amount actually credited (0 if nothing was refundable)
 */
const refundBookingToWallet = async (booking, { reason } = {}) => {
  if (!booking) return 0;

  const isPaid = ['success', 'completed', 'paid', 'partially_paid'].includes(
    String(booking.paymentStatus || '').toLowerCase()
  );
  if (!isPaid) return 0;

  // A partially paid (COD advance) booking has only ever taken the advance, so only the advance
  // can come back.
  const refundAmount = String(booking.paymentStatus).toLowerCase() === 'partially_paid'
    ? (booking.codAdvanceAmount || 0)
    : (booking.finalAmount || 0);

  if (refundAmount <= 0) return 0;

  const User = require('../models/User');
  const Transaction = require('../models/Transaction');

  const existingTxn = await Transaction.findOne({
    userId: booking.userId,
    bookingId: booking._id,
    type: 'refund'
  });
  if (existingTxn) return 0;

  const user = await User.findById(booking.userId);
  if (!user) return 0;

  user.wallet.balance = (user.wallet.balance || 0) + refundAmount;
  await user.save();

  await Transaction.create({
    userId: user._id,
    type: 'refund',
    amount: refundAmount,
    status: 'completed',
    paymentMethod: 'wallet',
    description: reason || `Refund for booking #${booking.bookingNumber} (${booking.serviceName || 'Service'})`,
    bookingId: booking._id,
    balanceAfter: user.wallet.balance
  });

  booking.paymentStatus = PAYMENT_STATUS.REFUNDED;
  return refundAmount;
};

module.exports = { refundBookingToWallet };
