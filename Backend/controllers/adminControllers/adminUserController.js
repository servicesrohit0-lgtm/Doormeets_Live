const User = require('../../models/User');
const Booking = require('../../models/Booking');
const { validationResult } = require('express-validator');
const { getCityOnlyFilter, getBookingQueryFilter } = require('../../utils/adminFilterHelper');

const generateUniqueReferralCode = async () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
    const referralCode = `DM-${suffix}`;
    if (!await User.exists({ referralCode })) return referralCode;
  }
  throw new Error('Unable to generate a unique referral code');
};

/**
 * Create a customer account from Admin > All Users.
 */
const createUser = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0]?.msg || 'Validation failed',
        errors: errors.array()
      });
    }

    const name = String(req.body.name || '').replace(/\s+/g, ' ').trim();
    const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    const email = String(req.body.email || '').trim().toLowerCase() || null;
    const address = req.body.address && typeof req.body.address === 'object' ? req.body.address : null;

    const phoneVariants = [phone, `91${phone}`, `+91${phone}`];
    const existingUser = await User.findOne({ phone: { $in: phoneVariants } }).select('_id isDeleted');
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: existingUser.isDeleted
          ? 'This phone number belongs to a deleted user account'
          : 'A user with this phone number already exists'
      });
    }

    const hasAddress = address && [address.addressLine1, address.city, address.state, address.pincode]
      .some((value) => String(value || '').trim());

    if (hasAddress) {
      if (!String(address.addressLine1 || '').trim() || !String(address.city || '').trim()
        || !String(address.state || '').trim() || !/^\d{6}$/.test(String(address.pincode || '').trim())) {
        return res.status(400).json({
          success: false,
          message: 'For an address, line 1, city, state and a valid 6-digit pincode are required'
        });
      }
    }

    const user = await User.create({
      name,
      phone,
      email,
      role: 'user',
      isActive: true,
      isPhoneVerified: true,
      isEmailVerified: false,
      referralCode: await generateUniqueReferralCode(),
      addresses: hasAddress ? [{
        type: address.type || 'home',
        addressLine1: String(address.addressLine1).trim(),
        addressLine2: String(address.addressLine2 || '').trim(),
        city: String(address.city).trim(),
        state: String(address.state).trim(),
        pincode: String(address.pincode).trim(),
        landmark: String(address.landmark || '').trim(),
        isDefault: true
      }] : []
    });

    res.status(201).json({
      success: true,
      message: 'User added successfully',
      data: user
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'A user with these details already exists' });
    }
    console.error('Create user error:', error);
    res.status(500).json({ success: false, message: 'Failed to add user. Please try again.' });
  }
};

/**
 * Get all users with filters and pagination
 */
const getAllUsers = async (req, res) => {
  try {
    const {
      search,
      isActive,
      isPhoneVerified,
      isEmailVerified,
      page = 1,
      limit = 20
    } = req.query;

    // Build query
    const query = {};

    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }
    if (isPhoneVerified !== undefined) {
      query.isPhoneVerified = isPhoneVerified === 'true';
    }
    if (isEmailVerified !== undefined) {
      query.isEmailVerified = isEmailVerified === 'true';
    }

    // Search by name, phone, or email
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // City Admin filter
    const cityFilter = await getCityOnlyFilter(req.user);
    Object.assign(query, cityFilter);

    // Get users
    const users = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count
    const total = await User.countDocuments(query);

    res.status(200).json({
      success: true,
      data: users,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all users error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch users. Please try again.'
    });
  }
};

/**
 * Get user details
 */
const getUserDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id).select('-password');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const cityFilter = await getCityOnlyFilter(req.user);
    if (cityFilter['address.city'] && cityFilter['address.city'].$in) {
      // If city filtering is active, verify user's city
      const allowedCities = cityFilter['address.city'].$in.map(r => r.toString().replace(/^\/\^/, '').replace(/\$\/i$/, ''));
      if (user.address && user.address.city && !allowedCities.includes(user.address.city)) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    // Get user booking stats
    const bookingStats = await Booking.aggregate([
      {
        $match: { userId: user._id }
      },
      {
        $group: {
          _id: null,
          totalBookings: { $sum: 1 },
          completedBookings: {
            $sum: {
              $cond: [{ $eq: ['$status', 'completed'] }, 1, 0]
            }
          },
          totalSpent: {
            $sum: {
              $cond: [
                { $eq: ['$paymentStatus', 'success'] },
                '$finalAmount',
                0
              ]
            }
          }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: {
        user,
        stats: bookingStats[0] || {
          totalBookings: 0,
          completedBookings: 0,
          totalSpent: 0
        }
      }
    });
  } catch (error) {
    console.error('Get user details error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user details. Please try again.'
    });
  }
};

/**
 * Admin edit of a user's details (profile, verification flags, addresses, wallet, loyalty points).
 * Credentials (password/passcode), role, FCM tokens and referral linkage are deliberately not
 * editable here. Wallet/loyalty changes are written to the Transaction ledger so the user's
 * history and running balance stay consistent and the change is auditable.
 */
const updateUserDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return res.status(400).json({ success: false, message: 'Name cannot be empty' });
      user.name = name;
    }

    if (body.phone !== undefined) {
      const phone = String(body.phone).trim();
      if (!/^\d{10}$/.test(phone.replace(/^\+?91/, ''))) {
        return res.status(400).json({ success: false, message: 'Enter a valid 10-digit phone number' });
      }
      if (phone !== user.phone) {
        const clash = await User.findOne({ phone, _id: { $ne: user._id } }).select('_id');
        if (clash) return res.status(409).json({ success: false, message: 'Another user already uses this phone number' });
        user.phone = phone;
      }
    }

    if (body.email !== undefined) {
      const email = String(body.email || '').trim().toLowerCase();
      if (email) {
        if (!/^\S+@\S+\.\S+$/.test(email)) {
          return res.status(400).json({ success: false, message: 'Enter a valid email address' });
        }
        if (email !== user.email) {
          const clash = await User.findOne({ email, _id: { $ne: user._id } }).select('_id');
          if (clash) return res.status(409).json({ success: false, message: 'Another user already uses this email' });
        }
      }
      user.email = email || undefined;
    }

    ['isActive', 'isPhoneVerified', 'isEmailVerified'].forEach((field) => {
      if (typeof body[field] === 'boolean') user[field] = body[field];
    });

    if (body.profilePhoto !== undefined) user.profilePhoto = body.profilePhoto || null;

    if (Array.isArray(body.addresses)) {
      user.addresses = body.addresses.map((a) => ({
        type: a.type || 'home',
        addressLine1: a.addressLine1,
        addressLine2: a.addressLine2,
        city: a.city,
        state: a.state,
        pincode: a.pincode,
        landmark: a.landmark,
        lat: a.lat,
        lng: a.lng,
        isDefault: !!a.isDefault
      }));
    }

    const ledger = [];
    const reason = String(body.adjustmentReason || '').trim();
    const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

    const newBalance = num(body.walletBalance);
    if (!Number.isNaN(newBalance)) {
      if (newBalance < 0) return res.status(400).json({ success: false, message: 'Wallet balance cannot be negative' });
      const oldBalance = user.wallet?.balance || 0;
      const diff = parseFloat((newBalance - oldBalance).toFixed(2));
      if (diff !== 0) {
        user.wallet.balance = parseFloat(newBalance.toFixed(2));
        ledger.push({
          userId: user._id,
          amount: Math.abs(diff),
          type: diff > 0 ? 'credit' : 'debit',
          paymentMethod: 'system',
          status: 'completed',
          description: `Wallet ${diff > 0 ? 'credited' : 'debited'} by support${reason ? ` - ${reason}` : ''}`,
          balanceBefore: oldBalance,
          balanceAfter: user.wallet.balance,
          metadata: { type: 'admin_wallet_adjustment', adminId: req.user?._id || req.user?.id }
        });
      }
    }

    const newPenalty = num(body.walletPenalty);
    if (!Number.isNaN(newPenalty)) {
      if (newPenalty < 0) return res.status(400).json({ success: false, message: 'Penalty cannot be negative' });
      user.wallet.penalty = parseFloat(newPenalty.toFixed(2));
    }

    const newPoints = num(body.loyaltyPoints);
    if (!Number.isNaN(newPoints)) {
      if (newPoints < 0 || !Number.isInteger(newPoints)) {
        return res.status(400).json({ success: false, message: 'Loyalty points must be a whole number, 0 or more' });
      }
      const oldPoints = user.loyaltyPoints || 0;
      const diff = newPoints - oldPoints;
      if (diff !== 0) {
        user.loyaltyPoints = newPoints;
        ledger.push({
          userId: user._id,
          amount: Math.abs(diff),
          type: diff > 0 ? 'credit' : 'debit',
          paymentMethod: 'system',
          status: 'completed',
          description: `${Math.abs(diff)} Loyalty Points ${diff > 0 ? 'added' : 'removed'} by support${reason ? ` - ${reason}` : ''}`,
          metadata: { type: 'loyalty_points', adminAdjustment: true, adminId: req.user?._id || req.user?.id }
        });
      }
    }

    await user.save();

    if (ledger.length) {
      const Transaction = require('../../models/Transaction');
      try {
        await Transaction.insertMany(ledger);
      } catch (txnErr) {
        console.error('Admin user edit: failed to write ledger rows:', txnErr);
      }
    }

    const updated = await User.findById(id).select('-password');
    res.status(200).json({ success: true, message: 'User updated successfully', data: updated });
  } catch (error) {
    console.error('Update user details error:', error);
    res.status(500).json({ success: false, message: 'Failed to update user. Please try again.' });
  }
};

/**
 * Block/unblock user
 */
const toggleUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    user.isActive = isActive !== undefined ? isActive : !user.isActive;
    await user.save();

    res.status(200).json({
      success: true,
      message: `User ${user.isActive ? 'activated' : 'blocked'} successfully`,
      data: user
    });
  } catch (error) {
    console.error('Toggle user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update user status. Please try again.'
    });
  }
};

/**
 * Delete user (soft delete)
 */
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Soft delete
    user.isActive = false;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete user. Please try again.'
    });
  }
};

/**
 * View user bookings
 */
const getUserBookings = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, page = 1, limit = 20 } = req.query;

    // Build query
    const query = { userId: id };
    if (status) {
      query.status = status;
    }
    const bookingFilter = await getBookingQueryFilter(req.user);
    Object.assign(query, bookingFilter);

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get bookings
    const bookings = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('vendorId', 'name businessName')
      .populate('serviceId', 'title iconUrl')
      .populate('workerId', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Booking.countDocuments(query);

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get user bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user bookings. Please try again.'
    });
  }
};

/**
 * View user wallet transactions
 */
const getUserWalletTransactions = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id).select('wallet');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Get wallet transactions from bookings
    const transactions = await Booking.find({
      userId: id,
      paymentMethod: 'wallet',
      paymentStatus: 'success'
    })
      .select('bookingNumber finalAmount createdAt')
      .sort({ createdAt: -1 })
      .limit(50);

    res.status(200).json({
      success: true,
      data: {
        balance: user.wallet.balance || 0,
        transactions
      }
    });
  } catch (error) {
    console.error('Get user wallet transactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet transactions. Please try again.'
    });
  }
};

/**
 * Get all user bookings with filters and pagination
 */
const getAllUserBookings = async (req, res) => {
  try {
    const { status, page = 1, limit = 20, search } = req.query;

    const query = {};

    if (status) {
      query.status = status;
    }

    // Search by user name or phone
    if (search) {
      const users = await User.find({
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { phone: { $regex: search, $options: 'i' } }
        ]
      }).select('_id');
      
      const userIds = users.map(u => u._id);
      query.userId = { $in: userIds };
    }
    
    const bookingFilter = await getBookingQueryFilter(req.user);
    Object.assign(query, bookingFilter);

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const bookings = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('userId', 'name phone email')
      .populate('workerId', 'name phone')
      .populate('serviceId', 'title')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Booking.countDocuments(query);

    res.status(200).json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all user bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user bookings'
    });
  }
};

/**
 * Get referral system statistics
 */
const getReferralStats = async (req, res) => {
  try {
    const Transaction = require('../../models/Transaction');

    const totalReferredUsers = await User.countDocuments({ referredBy: { $ne: null } });
    const rewardedReferrals = await User.countDocuments({ referredBy: { $ne: null }, referralStatus: 'rewarded' });
    const pendingReferrals = await User.countDocuments({ referredBy: { $ne: null }, referralStatus: 'pending' });

    // Calculate total referrer payouts and referee payouts from Transactions
    const referrerPayouts = await Transaction.find({
      type: 'credit',
      description: { $regex: /Referral Reward/i }
    });
    const totalReferrerPayoutsAmount = referrerPayouts.reduce((sum, tx) => sum + tx.amount, 0);

    const refereePayouts = await Transaction.find({
      type: 'credit',
      description: { $regex: /Welcome Bonus/i }
    });
    const totalRefereePayoutsAmount = refereePayouts.reduce((sum, tx) => sum + tx.amount, 0);

    res.status(200).json({
      success: true,
      stats: {
        totalReferredUsers,
        rewardedReferrals,
        pendingReferrals,
        totalReferrerPayoutsAmount,
        totalRefereePayoutsAmount,
        totalPayoutsAmount: totalReferrerPayoutsAmount + totalRefereePayoutsAmount
      }
    });
  } catch (error) {
    console.error('Get referral stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch referral statistics'
    });
  }
};

/**
 * Get detailed list of referrals
 */
const getReferralsList = async (req, res) => {
  try {
    const referrals = await User.find({ referredBy: { $ne: null } })
      .select('name phone email referralStatus createdAt referredBy')
      .populate('referredBy', 'name phone email')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: referrals
    });
  } catch (error) {
    console.error('Get referrals list error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch referrals list'
    });
  }
};

module.exports = {
  createUser,
  getAllUsers,
  getUserDetails,
  updateUserDetails,
  toggleUserStatus,
  deleteUser,
  getUserBookings,
  getUserWalletTransactions,
  getAllUserBookings,
  getReferralStats,
  getReferralsList
};

