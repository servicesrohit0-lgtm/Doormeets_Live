const User = require('../../models/User');
const Cart = require('../../models/Cart');
const Settings = require('../../models/Settings');
const Service = require('../../models/Service');
const Category = require('../../models/Category');
const { validationResult } = require('express-validator');
const cloudinaryService = require('../../services/cloudinaryService');

/**
 * Get user profile
 */
const getProfile = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId).select('-password -otp -__v');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Lazy Check: Update plan expiry if needed
    if (user.plans && user.plans.isActive && user.plans.expiry) {
      if (new Date() > new Date(user.plans.expiry)) {
        user.plans.isActive = false;
        await user.save();
      }
    }

    res.status(200).json({
      success: true,
      user: {
        id: user._id,
        name: user.name || 'Verified Customer',
        email: user.email || null,
        phone: user.phone || null,
        isPhoneVerified: user.isPhoneVerified || false,
        isEmailVerified: user.isEmailVerified || false,
        profilePhoto: user.profilePhoto || null,
        addresses: user.addresses || [],
        plans: user.plans || {},
        settings: user.settings || {},
        wallet: user.wallet || { balance: 0 },
        loyaltyPoints: user.loyaltyPoints || 0,
        hasPasscode: Boolean(user.hasPasscode),
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch profile. Please try again.'
    });
  }
};

/**
 * Update user profile
 */
const updateProfile = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { name, email, addresses, profilePhoto, settings } = req.body;

    console.log('[Profile Update] Request for user:', userId);
    console.log('[Profile Update] Data received:', { name, email, profilePhoto: profilePhoto ? 'provided' : 'not provided' });

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Build update object
    const updateData = {};

    // Update fields
    if (name && name.trim()) {
      updateData.name = name.trim();
    }

    if (email !== undefined) {
      if (email && email.trim()) {
        // Check if email is already taken by another user
        const existingUser = await User.findOne({ email: email.toLowerCase(), _id: { $ne: userId } });
        if (existingUser) {
          return res.status(400).json({
            success: false,
            message: 'Email already in use'
          });
        }
        updateData.email = email.toLowerCase();
      } else {
        // Allow clearing email
        updateData.email = null;
      }
    }

    // Update profile photo - upload to Cloudinary if it's a base64 string
    if (profilePhoto) {
      if (profilePhoto.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(profilePhoto, { folder: 'users/profiles' });
        if (uploadRes.success) {
          updateData.profilePhoto = uploadRes.url;
        }
      } else {
        updateData.profilePhoto = profilePhoto;
      }
    }

    // Update addresses
    let newDefaultAddress = null;
    if (addresses && Array.isArray(addresses)) {
      updateData.addresses = addresses;
      // If they picked a different address as default, treat its lat/lng the same way a fresh GPS
      // fix is treated — it moves their zone (and calling line) just like changing location live
      // does, unless an admin already pinned their zone by hand.
      const newDefault = addresses.find(a => a.isDefault);
      const oldDefault = (user.addresses || []).find(a => a.isDefault);
      const samePlace = newDefault && oldDefault &&
        Number(newDefault.lat) === Number(oldDefault.lat) &&
        Number(newDefault.lng) === Number(oldDefault.lng);
      if (newDefault && !samePlace && Number.isFinite(Number(newDefault.lat)) && Number.isFinite(Number(newDefault.lng))) {
        newDefaultAddress = newDefault;
      }
    }

    // Update settings
    if (settings) {
      if (settings.notifications !== undefined) {
        updateData['settings.notifications'] = settings.notifications;
      }
      if (settings.language) {
        updateData['settings.language'] = settings.language;
      }
    }

    console.log('[Profile Update] Updating with:', updateData);

    // Use findByIdAndUpdate for atomic update
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password -otp -__v');

    console.log('[Profile Update] Updated user:', updatedUser?.name, updatedUser?.email);

    if (newDefaultAddress) {
      const { resolveUserZoneFromLocation } = require('../../utils/resolveUserZone');
      resolveUserZoneFromLocation(updatedUser, Number(newDefaultAddress.lat), Number(newDefaultAddress.lng)).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
        isPhoneVerified: updatedUser.isPhoneVerified,
        isEmailVerified: updatedUser.isEmailVerified,
        profilePhoto: updatedUser.profilePhoto || null,
        addresses: updatedUser.addresses || [],
        plans: updatedUser.plans || {},
        settings: updatedUser.settings || {},
        wallet: updatedUser.wallet || { balance: 0 },
        hasPasscode: Boolean(updatedUser.hasPasscode)
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update profile. Please try again.'
    });
  }
};

/**
 * Get consolidated checkout data (Profile + Cart + Settings)
 */
const getCheckoutData = async (req, res) => {
  try {
    const userId = req.user.id;

    // Fetch all 3 in parallel
    const [user, cart, settings] = await Promise.all([
      User.findById(userId).select('addresses phone name loyaltyPoints wallet'),
      Cart.findOne({ userId }).populate('items.serviceId', 'title iconUrl slug codAdvanceAmount codEnabled packages').populate('items.categoryId', 'title slug minCartAmount minCartServiceCharge'),
      Settings.findOne({ type: 'global' })
        .select('visitedCharges serviceGstPercentage partsGstPercentage commissionPercentage loyaltyPointsRedemptionRate isInstantBookingEnabled instantBookingZoneIds instantBookingZoneSettings instantBookingMarkup instantBookingWaitTime instantBookingWindowHours showArrivalTime paintingRates maxSearchTime maxWalletUsagePercentage waveDuration slotsStartTime slotsEndTime slotIntervalGap')
        .populate('instantBookingZoneSettings.zoneId', 'name isActive')
    ]);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.status(200).json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        addresses: user.addresses || [],
        loyaltyPoints: user.loyaltyPoints || 0,
        wallet: user.wallet || { balance: 0 }
      },
      cartItems: cart ? cart.items : [],
      settings: settings || { visitedCharges: 29, serviceGstPercentage: 18, partsGstPercentage: 0, commissionPercentage: 20 }
    });
  } catch (error) {
    console.error('Get checkout data error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch checkout data'
    });
  }
};

/**
 * Get user referral details and stats
 */
const getReferralDetails = async (req, res) => {
  try {
    const userId = req.user.id;
    const User = require('../../models/User');
    const Settings = require('../../models/Settings');
    const Transaction = require('../../models/Transaction');

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Dynamic fallback generation of referral code for old users
    let referralCode = user.referralCode;
    if (!referralCode) {
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 10) {
        const randStr = Math.random().toString(36).substring(2, 8).toUpperCase();
        referralCode = `DM-${randStr}`;
        const existingCode = await User.findOne({ referralCode });
        if (!existingCode) {
          isUnique = true;
        }
        attempts++;
      }
      user.referralCode = referralCode;
      await user.save();
    }

    // Get referral rewards from settings
    const settings = await Settings.findOne({ type: 'global' });
    const referrerReward = settings?.referralRewardReferrer !== undefined ? settings.referralRewardReferrer : 100;
    const refereeReward = settings?.referralRewardReferee !== undefined ? settings.referralRewardReferee : 100;

    // Get stats
    const successfulReferrals = await User.countDocuments({ referredBy: userId, referralStatus: 'rewarded' });

    // Sum referral reward credits from Transactions
    const referralTransactions = await Transaction.find({
      userId,
      type: 'credit',
      description: { $regex: /Referral Reward/i }
    });
    const totalEarnings = referralTransactions.reduce((sum, tx) => sum + tx.amount, 0);

    res.status(200).json({
      success: true,
      referralCode,
      referrerReward,
      refereeReward,
      successfulReferrals,
      totalEarnings
    });
  } catch (error) {
    console.error('Get referral details error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch referral details'
    });
  }
};

/**
 * The app calls this once it has the user's GPS fix (after the location permission is granted) —
 * same coordinates it already uses to pick the zone for the catalogue/home screen. Resolving the
 * zone here too and saving it on the user's own record (crm.zoneId) is what lets support
 * (Admin > Users, and the zone's IVR number) find and call this person under the right zone,
 * without an admin having to set it by hand for every signup.
 *
 * Never overwrites a zone an admin picked on purpose (crm.zoneSource === 'manual').
 */
const updateLocation = async (req, res) => {
  try {
    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ success: false, message: 'A valid lat/lng is required.' });
    }

    const user = await User.findById(req.user.id).select('crm.zoneId crm.zoneSource crm.ivrAgentId crm.ivrAgentSource');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const { resolveUserZoneFromLocation } = require('../../utils/resolveUserZone');
    const result = await resolveUserZoneFromLocation(user, lat, lng);

    res.json({ success: true, zoneId: result.zoneId, zoneName: result.zoneName, changed: result.changed });
  } catch (error) {
    console.error('Update location error:', error);
    res.status(500).json({ success: false, message: 'Could not save your location' });
  }
};

module.exports = {
  getProfile,
  updateProfile,
  getCheckoutData,
  getReferralDetails,
  updateLocation
};
