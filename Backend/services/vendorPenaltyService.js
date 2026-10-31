const Vendor = require('../models/Vendor');
const Transaction = require('../models/Transaction');
const { rupeesToCredits, creditsToRupees } = require('../utils/walletCreditHelper');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Charge a vendor a penalty from their wallet (e.g. admin replaced them on a booking they had
 * already accepted).
 *
 * The penalty comes out of the spendable balance the vendor sees (wallet.credits, with the
 * incentives bucket drained before earnings, like every other admin debit). If the wallet cannot
 * cover all of it, whatever is available is taken and the shortfall is added to wallet.dues so it
 * is still owed to the platform instead of silently disappearing.
 *
 * One `penalty` Transaction is written — it is what the vendor's wallet history and admin's
 * transaction list both show.
 */
const chargeVendorPenalty = async ({ vendorId, booking, amount, reason = '' }) => {
  const penalty = round2(amount);
  if (!(penalty > 0)) return null;

  const vendor = await Vendor.findById(vendorId).select('wallet zoneId zoneIds').lean();
  if (!vendor) return null;

  const credits = Number(vendor.wallet?.credits) || 0;
  const creditsBefore = credits;
  const availableRupees = Math.max(0, await creditsToRupees(credits));

  const fromWallet = round2(Math.min(penalty, availableRupees));
  const shortfall = round2(penalty - fromWallet);
  const creditsToDeduct = fromWallet > 0 ? await rupeesToCredits(fromWallet) : 0;

  const incentives = Number(vendor.wallet?.incentives) || 0;
  const earnings = Number(vendor.wallet?.earnings) || 0;
  const fromIncentives = Math.min(incentives, fromWallet);
  const fromEarnings = Math.min(earnings, round2(fromWallet - fromIncentives));

  const inc = {};
  if (creditsToDeduct > 0) inc['wallet.credits'] = -creditsToDeduct;
  if (fromIncentives > 0) inc['wallet.incentives'] = -fromIncentives;
  if (fromEarnings > 0) inc['wallet.earnings'] = -fromEarnings;
  if (shortfall > 0) inc['wallet.dues'] = shortfall;
  if (Object.keys(inc).length) await Vendor.updateOne({ _id: vendorId }, { $inc: inc });
  await Vendor.updateOne({ _id: vendorId, 'wallet.credits': { $lt: 0 } }, { $set: { 'wallet.credits': 0 } });

  const creditsAfter = Math.max(0, creditsBefore - creditsToDeduct);
  const rate = creditsBefore > 0 && availableRupees > 0 ? availableRupees / creditsBefore : 10;

  const number = booking?.bookingNumber || '';
  const tx = await Transaction.create({
    vendorId,
    bookingId: booking?._id || null,
    zoneId: booking?.zoneId || vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
    type: 'penalty',
    amount: penalty,
    status: 'completed',
    paymentMethod: 'wallet',
    referenceType: 'vendor_replacement_penalty',
    balanceBefore: round2(creditsBefore * rate),
    balanceAfter: round2(creditsAfter * rate),
    description:
      `Penalty ₹${penalty} charged — admin replaced you on booking #${number}` +
      (reason ? ` (${reason})` : '') +
      (shortfall > 0 ? `. ₹${shortfall} could not be covered by your wallet and was added to your dues.` : ''),
    metadata: { penaltyType: 'admin_replacement', fromWallet, shortfall }
  });

  return { transaction: tx, penalty, fromWallet, shortfall };
};

module.exports = { chargeVendorPenalty };
