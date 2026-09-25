const Voucher = require('../../models/Voucher');
const User = require('../../models/User');
const Transaction = require('../../models/Transaction');
const {
  VoucherValidationError,
  validateAndCalculateVoucher,
  reserveVoucherUsage,
  releaseVoucherUsage
} = require('../../utils/voucherValidator');

// Create Gift Card / Voucher (Admin Only)
exports.createVoucher = async (req, res) => {
  try {
    const { code, type, value, discountType, serviceId, categoryId, maxDiscountQty, minOrderValue, expiryDate, usageLimit, oneTimePerUser } = req.body;

    if (!code || !type || value === undefined || !expiryDate) {
      return res.status(400).json({ success: false, message: 'Code, type, value and expiry date are required.' });
    }

    const uppercaseCode = code.trim().toUpperCase();

    // Check if voucher already exists
    const existing = await Voucher.findOne({ code: uppercaseCode });
    if (existing) {
      return res.status(400).json({ success: false, message: 'A gift card or voucher with this code already exists.' });
    }

    const expDate = new Date(expiryDate);
    expDate.setHours(23, 59, 59, 999);

    const voucher = await Voucher.create({
      code: uppercaseCode,
      type,
      value: Number(value),
      discountType: ['service_discount', 'all_discount'].includes(type) ? discountType : null,
      serviceId: type === 'service_discount' ? (serviceId || null) : null,
      categoryId: type === 'service_discount' ? (categoryId || null) : null,
      maxDiscountQty: type === 'service_discount' && maxDiscountQty ? Number(maxDiscountQty) : null,
      minOrderValue: Number(minOrderValue || 0),
      expiryDate: expDate,
      usageLimit: usageLimit ? Number(usageLimit) : null,
      oneTimePerUser: oneTimePerUser !== undefined ? oneTimePerUser : true
    });

    res.status(201).json({ success: true, data: voucher });
  } catch (error) {
    console.error('Create voucher error:', error);
    res.status(500).json({ success: false, message: 'Server error while creating gift voucher' });
  }
};

// Get All Vouchers (Admin Only)
exports.getAllVouchers = async (req, res) => {
  try {
    const vouchers = await Voucher.find()
      .populate('serviceId', 'title')
      .populate('categoryId', 'title')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, data: vouchers });
  } catch (error) {
    console.error('Get vouchers error:', error);
    res.status(500).json({ success: false, message: 'Server error while fetching gift vouchers' });
  }
};

// Update Voucher (Admin Only)
exports.updateVoucher = async (req, res) => {
  try {
    const { code, type, value, discountType, serviceId, categoryId, maxDiscountQty, minOrderValue, expiryDate, usageLimit, oneTimePerUser, isActive } = req.body;

    const voucher = await Voucher.findById(req.params.id);
    if (!voucher) {
      return res.status(404).json({ success: false, message: 'Gift voucher not found.' });
    }

    const updateFields = {
      isActive: isActive !== undefined ? isActive : voucher.isActive,
      type: type !== undefined ? type : voucher.type,
      serviceId: type === 'service_discount' ? serviceId : null,
      categoryId: type === 'service_discount' ? categoryId : null,
      oneTimePerUser: oneTimePerUser !== undefined ? oneTimePerUser : voucher.oneTimePerUser
    };

    if (code) {
      const uppercaseCode = code.trim().toUpperCase();
      const existing = await Voucher.findOne({ code: uppercaseCode, _id: { $ne: voucher._id } });
      if (existing) {
        return res.status(400).json({ success: false, message: 'Another gift voucher with this code already exists.' });
      }
      updateFields.code = uppercaseCode;
    }

    if (value !== undefined) updateFields.value = Number(value);
    if (discountType) updateFields.discountType = discountType;
    if (maxDiscountQty !== undefined) updateFields.maxDiscountQty = maxDiscountQty ? Number(maxDiscountQty) : null;
    if (minOrderValue !== undefined) updateFields.minOrderValue = Number(minOrderValue);
    if (expiryDate) {
      const expDate = new Date(expiryDate);
      expDate.setHours(23, 59, 59, 999);
      updateFields.expiryDate = expDate;
    }
    if (usageLimit !== undefined) updateFields.usageLimit = usageLimit ? Number(usageLimit) : null;

    const updatedVoucher = await Voucher.findByIdAndUpdate(
      req.params.id,
      updateFields,
      { new: true, runValidators: true }
    );

    res.status(200).json({ success: true, data: updatedVoucher });
  } catch (error) {
    console.error('Update voucher error:', error);
    res.status(500).json({ success: false, message: 'Server error while updating gift voucher' });
  }
};

// Delete Voucher (Admin Only)
exports.deleteVoucher = async (req, res) => {
  try {
    const voucher = await Voucher.findByIdAndDelete(req.params.id);
    if (!voucher) {
      return res.status(404).json({ success: false, message: 'Gift voucher not found.' });
    }
    res.status(200).json({ success: true, message: 'Gift voucher deleted successfully.' });
  } catch (error) {
    console.error('Delete voucher error:', error);
    res.status(500).json({ success: false, message: 'Server error while deleting gift voucher' });
  }
};

/**
 * Redeem / preview a gift voucher.
 *
 *  - `wallet` vouchers are TERMINAL here: the slot is claimed atomically and the balance is
 *    credited immediately. This is the only place a wallet voucher is ever consumed.
 *  - discount vouchers are a PREVIEW only: the discount shown here is recomputed server-side
 *    at booking time (see createBooking), and the usage slot is claimed there, not here.
 */
exports.redeemVoucher = async (req, res) => {
  try {
    const { code, serviceId, basePrice, quantity } = req.body;
    const userId = req.user.id;

    let voucher, discountAmount;
    try {
      ({ voucher, discountAmount } = await validateAndCalculateVoucher({
        code,
        basePrice,
        serviceId,
        quantity,
        userId
      }));
    } catch (err) {
      if (err instanceof VoucherValidationError) {
        return res.status(400).json({ success: false, message: err.message });
      }
      throw err;
    }

    // --- CASE A: WALLET TOP-UP VOUCHER (consumed here and now) ---
    if (voucher.type === 'wallet') {
      // Claim the slot FIRST, atomically. If this returns null another request won the race
      // and nothing has been credited yet, so there is no wallet change to unwind.
      const reserved = await reserveVoucherUsage(voucher._id, userId);
      if (!reserved) {
        return res.status(400).json({
          success: false,
          message: 'This gift voucher has already been claimed.'
        });
      }

      // Atomic balance increment — a read-modify-write here could lose a concurrent credit.
      const updatedUser = await User.findByIdAndUpdate(
        userId,
        { $inc: { 'wallet.balance': voucher.value } },
        { new: true }
      );

      if (!updatedUser) {
        // Give the slot back rather than burning a voucher for a user that no longer exists.
        await releaseVoucherUsage(voucher._id, userId);
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      const newWalletBal = updatedUser.wallet?.balance || 0;
      await Transaction.create({
        userId: updatedUser._id,
        amount: voucher.value,
        type: 'credit',
        paymentMethod: 'system',
        status: 'completed',
        description: `Redeemed Gift Card ${voucher.code}`,
        balanceBefore: parseFloat((newWalletBal - voucher.value).toFixed(2)),
        balanceAfter: newWalletBal
      });

      return res.status(200).json({
        success: true,
        message: `Congratulations! ₹${voucher.value} has been instantly added to your wallet.`,
        data: {
          type: 'wallet',
          value: voucher.value,
          newBalance: updatedUser.wallet?.balance ?? 0
        }
      });
    }

    // --- CASE B: DISCOUNT VOUCHER — preview only, nothing is consumed ---
    // Bare validity check (user typed a code without a cart in front of them).
    if (basePrice === undefined) {
      return res.status(200).json({
        success: true,
        message: 'Gift voucher is valid!',
        data: {
          code: voucher.code,
          type: voucher.type,
          discountType: voucher.discountType,
          discountValue: voucher.value
        }
      });
    }

    res.status(200).json({
      success: true,
      message: 'Gift voucher applied successfully!',
      data: {
        code: voucher.code,
        type: voucher.type,
        discountType: voucher.discountType,
        discountValue: voucher.value,
        discountAmount,
        finalPrice: Number((Number(basePrice) - discountAmount).toFixed(2))
      }
    });
  } catch (error) {
    console.error('Redeem voucher error:', error);
    res.status(500).json({ success: false, message: 'Server error while claiming gift card' });
  }
};
