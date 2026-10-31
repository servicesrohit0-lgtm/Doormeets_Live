const Vendor = require('../models/Vendor');
const LeadFeeHold = require('../models/LeadFeeHold');
const CreditTransaction = require('../models/CreditTransaction');
const Transaction = require('../models/Transaction');
const { creditsToRupees } = require('../utils/walletCreditHelper');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Lead-acceptance fee as a HOLD instead of platform income.
 *
 * acceptBooking already takes the fee out of the vendor's spendable balance (wallet.credits and the
 * incentives/earnings buckets). This records it as frozen against that booking: the vendor sees it
 * under "Frozen", admin sees a freeze entry in history (no revenue is booked), and
 * releaseLeadFeeHold() gives it back once the work is done or the booking is cancelled.
 */
const recordLeadFeeHold = async ({ vendorId, booking, amount, credits, fromIncentives = 0, fromEarnings = 0 }) => {
  // Upsert on (booking, vendor): a vendor who cancelled and later re-accepts the same booking
  // re-opens the same row instead of tripping the unique index.
  const hold = await LeadFeeHold.findOneAndUpdate(
    { bookingId: booking._id, vendorId },
    {
      $set: {
        zoneId: booking.zoneId || null,
        amount: round2(amount),
        credits,
        fromIncentives: round2(fromIncentives),
        fromEarnings: round2(fromEarnings),
        status: 'held',
        releaseReason: null,
        releasedAt: null,
        heldAt: new Date()
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  await CreditTransaction.create({
    vendorId,
    bookingId: booking._id,
    referenceId: booking._id,
    type: 'lead_freeze',
    amount: credits,
    description: `Lead fee frozen - ${credits.toFixed(2)} Credits (₹${round2(amount)}) for booking #${booking.bookingNumber}. Returned after work is done.`
  });

  await Transaction.create({
    vendorId,
    bookingId: booking._id,
    zoneId: booking.zoneId || null,
    amount: round2(amount),
    type: 'lead_freeze',
    status: 'completed',
    paymentMethod: 'wallet',
    description: `Lead fee ₹${round2(amount)} frozen from vendor for booking #${booking.bookingNumber} (held, not platform income)`
  });

  return hold;
};

/**
 * Give a held lead fee back to the vendor. Safe to call from every completion / cancellation path:
 * the held -> released flip is one atomic update, so only the first caller does anything.
 * Returns the released hold, or null when there is nothing held (legacy booking, already released).
 */
const releaseLeadFeeHold = async (bookingId, reason = 'work_done', vendorId = null) => {
  const filter = { bookingId, status: 'held' };
  if (vendorId) filter.vendorId = vendorId;

  const hold = await LeadFeeHold.findOneAndUpdate(
    filter,
    { $set: { status: 'released', releaseReason: reason, releasedAt: new Date() } },
    { new: true }
  );
  if (!hold) return null;

  await Vendor.updateOne(
    { _id: hold.vendorId },
    {
      $inc: {
        'wallet.credits': hold.credits,
        'wallet.frozenCredits': -hold.credits,
        ...(hold.fromIncentives > 0 ? { 'wallet.incentives': hold.fromIncentives } : {}),
        ...(hold.fromEarnings > 0 ? { 'wallet.earnings': hold.fromEarnings } : {})
      }
    }
  );
  // Never leave a negative frozen balance behind (a manual edit could have cleared it).
  await Vendor.updateOne({ _id: hold.vendorId, 'wallet.frozenCredits': { $lt: 0 } }, { $set: { 'wallet.frozenCredits': 0 } });

  const Booking = require('../models/Booking');
  const booking = await Booking.findById(hold.bookingId).select('bookingNumber zoneId').lean();
  const number = booking?.bookingNumber || String(hold.bookingId);
  const why = reason === 'cancelled' ? 'booking cancelled' : 'work done';
  const rupees = hold.amount || (await creditsToRupees(hold.credits));

  await CreditTransaction.create({
    vendorId: hold.vendorId,
    bookingId: hold.bookingId,
    referenceId: hold.bookingId,
    type: 'lead_unfreeze',
    amount: hold.credits,
    description: `Lead fee returned - ${hold.credits.toFixed(2)} Credits (₹${round2(rupees)}) for booking #${number} (${why})`
  });

  await Transaction.create({
    vendorId: hold.vendorId,
    bookingId: hold.bookingId,
    zoneId: booking?.zoneId || hold.zoneId || null,
    amount: round2(rupees),
    type: 'lead_unfreeze',
    status: 'completed',
    paymentMethod: 'wallet',
    description: `Lead fee ₹${round2(rupees)} unfrozen and returned to vendor for booking #${number} (${why})`
  });

  console.log(`[LeadFeeHold] Released ₹${rupees} to vendor ${hold.vendorId} for booking #${number} (${why})`);
  return hold;
};

module.exports = { recordLeadFeeHold, releaseLeadFeeHold };
