const Voucher = require('../models/Voucher');
const Service = require('../models/Service');

/**
 * Typed error for gift-voucher validation failures — carries a user-facing `message` and
 * leaves the HTTP status decision with the caller (400 for all of these today).
 */
class VoucherValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VoucherValidationError';
  }
}

/**
 * Single source of truth for "is this gift voucher valid, and what's the discount?" — used by
 * both the checkout preview endpoint (redeemVoucher) and the real booking-creation path
 * (createBooking).
 *
 * This mirrors utils/promoValidator.js deliberately. Previously the discount was computed once
 * in the preview, from a CLIENT-SUPPLIED basePrice, and then never re-derived: createBooking
 * simply trusted whatever `discount` number the client posted alongside the voucher code. Both
 * call sites now share this function and compute against a server-side price, so the two can
 * never drift and a tampered client total can never be charged.
 *
 * @param {Object} params
 * @param {string} params.code
 * @param {number} params.basePrice - server-computed base price, never a client-supplied number
 * @param {string} [params.serviceId]
 * @param {number} [params.quantity]
 * @param {string} [params.userId] - required to enforce oneTimePerUser
 * @returns {Promise<{ voucher: Object, discountAmount: number }>}
 * @throws {VoucherValidationError} with a user-facing message on any validation failure
 */
const validateAndCalculateVoucher = async ({ code, basePrice, serviceId, quantity, userId }) => {
  if (!code) {
    throw new VoucherValidationError('Gift voucher code is required.');
  }

  const voucher = await Voucher.findOne({ code: String(code).trim().toUpperCase(), isActive: true });
  if (!voucher) {
    throw new VoucherValidationError('Invalid or inactive gift voucher code.');
  }

  // Valid until 11:59:59.999 PM of the expiry date.
  const exp = new Date(voucher.expiryDate);
  exp.setHours(23, 59, 59, 999);
  if (exp < new Date()) {
    throw new VoucherValidationError('This gift voucher has expired.');
  }

  if (voucher.usageLimit !== null && voucher.usageCount >= voucher.usageLimit) {
    throw new VoucherValidationError('Usage limit for this gift voucher has been reached.');
  }

  if (voucher.oneTimePerUser) {
    if (!userId) {
      throw new VoucherValidationError('Please sign in to use this gift voucher.');
    }
    const alreadyRedeemed = (voucher.redeemedBy || []).some(
      (r) => r.userId && r.userId.toString() === String(userId)
    );
    if (alreadyRedeemed) {
      throw new VoucherValidationError('You have already claimed this gift voucher once.');
    }
  }

  // Wallet vouchers are credited outright at redeem time; they carry no checkout discount.
  if (voucher.type === 'wallet') {
    return { voucher, discountAmount: 0 };
  }

  const price = Number(basePrice) || 0;
  if (price < voucher.minOrderValue) {
    throw new VoucherValidationError(
      `Minimum order value of ₹${voucher.minOrderValue} is required to claim this voucher.`
    );
  }

  if (voucher.type === 'service_discount') {
    if (voucher.serviceId && (!serviceId || String(serviceId) !== String(voucher.serviceId))) {
      throw new VoucherValidationError('This gift voucher is not applicable to the selected service.');
    }
    if (voucher.categoryId) {
      const service = serviceId ? await Service.findById(serviceId).select('categoryId').lean() : null;
      if (!service || String(service.categoryId) !== String(voucher.categoryId)) {
        throw new VoucherValidationError('This gift voucher is not applicable to services in this category.');
      }
    }
  }

  const itemQty = Number(quantity || 1) || 1;
  const eligibleQty = voucher.maxDiscountQty ? Math.min(itemQty, Number(voucher.maxDiscountQty)) : itemQty;
  const unitPrice = price / itemQty;
  const eligiblePrice = unitPrice * eligibleQty;

  let discountAmount = 0;
  if (voucher.discountType === 'flat') {
    discountAmount = voucher.value * eligibleQty;
  } else {
    discountAmount = (eligiblePrice * voucher.value) / 100;
  }

  if (discountAmount > eligiblePrice) discountAmount = eligiblePrice;
  if (discountAmount > price) discountAmount = price;
  if (discountAmount < 0) discountAmount = 0;

  return {
    voucher,
    discountAmount: Number(discountAmount.toFixed(2))
  };
};

/**
 * Atomically claims one usage slot on a voucher: increments usageCount and records the
 * redeeming user, but only if the global limit still has room AND (when oneTimePerUser is set)
 * this user has not already redeemed it.
 *
 * Both conditions live in the query filter, so two concurrent requests cannot both succeed —
 * the previous `voucher.usageCount += 1; await voucher.save()` was a read-modify-write that
 * could double-credit a wallet voucher or push usageCount past usageLimit.
 *
 * @returns {Promise<Object|null>} the updated Voucher doc, or null if the slot could not be claimed
 */
const reserveVoucherUsage = async (voucherId, userId) => {
  const filter = {
    _id: voucherId,
    isActive: true,
    $or: [{ usageLimit: null }, { $expr: { $lt: ['$usageCount', '$usageLimit'] } }]
  };

  // Guard the per-user limit in the same atomic filter.
  if (userId) {
    filter.$and = [
      {
        $or: [
          { oneTimePerUser: { $ne: true } },
          { 'redeemedBy.userId': { $ne: userId } }
        ]
      }
    ];
  }

  return Voucher.findOneAndUpdate(
    filter,
    {
      $inc: { usageCount: 1 },
      $push: { redeemedBy: { userId: userId || null, redeemedAt: new Date() } }
    },
    { new: true }
  );
};

/**
 * Releases a previously claimed usage slot (e.g. on booking cancellation): decrements
 * usageCount, floored at 0, and removes this user's most recent redemption record so a
 * oneTimePerUser voucher becomes usable again.
 */
const releaseVoucherUsage = async (voucherId, userId) => {
  const voucher = await Voucher.findById(voucherId).select('usageCount redeemedBy');
  if (!voucher) return;

  if (voucher.usageCount > 0) {
    await Voucher.findByIdAndUpdate(voucherId, { $inc: { usageCount: -1 } });
  }

  if (!userId) return;

  // Drop only the latest entry for this user, not every historical one.
  const entries = (voucher.redeemedBy || []).filter(
    (r) => r.userId && r.userId.toString() === String(userId)
  );
  if (entries.length === 0) return;

  const latest = entries.reduce((a, b) =>
    new Date(a.redeemedAt || 0) >= new Date(b.redeemedAt || 0) ? a : b
  );
  await Voucher.findByIdAndUpdate(voucherId, { $pull: { redeemedBy: { _id: latest._id } } });
};

module.exports = {
  VoucherValidationError,
  validateAndCalculateVoucher,
  reserveVoucherUsage,
  releaseVoucherUsage
};
