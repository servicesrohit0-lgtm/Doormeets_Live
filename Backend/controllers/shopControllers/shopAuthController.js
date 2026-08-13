const ShopOwner = require('../../models/ShopOwner');
const { generateTokenPair } = require('../../utils/tokenService');
const { USER_ROLES } = require('../../utils/constants');
const { generateOTP, hashOTP, storeOTP, verifyOTP, checkRateLimit } = require('../../utils/redisOtp.util');
const { sendOTP: sendSMSOTP } = require('../../services/smsService');

/**
 * Register a new Shop Owner
 */
const register = async (req, res) => {
  try {
    const { name, phone, email, businessName, password } = req.body;

    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number.' });
    }

    const existing = await ShopOwner.findOne({ phone: cleanPhone, isDeleted: { $ne: true } });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Phone number already registered.' });
    }

    // Generate unique referral code
    let referralCode;
    let codeExists = true;
    while (codeExists) {
      const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
      referralCode = `SH-${rand}`;
      const found = await ShopOwner.findOne({ referralCode });
      if (!found) codeExists = false;
    }

    const shopOwner = await ShopOwner.create({
      name,
      phone: cleanPhone,
      email,
      businessName,
      password,
      referralCode
    });

    const loginSessionId = Date.now().toString();
    const tokens = generateTokenPair({
      userId: shopOwner._id,
      role: 'shop_owner',
      loginSessionId
    });

    res.status(201).json({
      success: true,
      message: 'Shop Owner registered successfully.',
      data: {
        id: shopOwner._id,
        name: shopOwner.name,
        phone: shopOwner.phone,
        email: shopOwner.email,
        businessName: shopOwner.businessName,
        referralCode: shopOwner.referralCode,
        wallet: shopOwner.wallet
      },
      ...tokens
    });
  } catch (error) {
    console.error('Shop Owner Register error:', error);
    res.status(500).json({ success: false, message: 'Registration failed. Please try again.' });
  }
};

/**
 * Login Shop Owner
 */
const login = async (req, res) => {
  try {
    const { phone, password } = req.body;

    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    const shopOwner = await ShopOwner.findOne({ phone: cleanPhone, isDeleted: { $ne: true } }).select('+password');

    if (!shopOwner) {
      return res.status(400).json({ success: false, message: 'Invalid phone or password.' });
    }

    if (!shopOwner.isActive) {
      return res.status(403).json({ success: false, message: 'Account is deactivated. Please contact support.' });
    }

    const isMatch = await shopOwner.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid phone or password.' });
    }

    const loginSessionId = Date.now().toString();
    const tokens = generateTokenPair({
      userId: shopOwner._id,
      role: 'shop_owner',
      loginSessionId
    });

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        id: shopOwner._id,
        name: shopOwner.name,
        phone: shopOwner.phone,
        email: shopOwner.email,
        businessName: shopOwner.businessName,
        referralCode: shopOwner.referralCode,
        wallet: shopOwner.wallet
      },
      ...tokens
    });
  } catch (error) {
    console.error('Shop Owner Login error:', error);
    res.status(500).json({ success: false, message: 'Login failed. Please try again.' });
  }
};

/**
 * Get Shop Owner Profile
 */
const getProfile = async (req, res) => {
  try {
    const shopOwner = await ShopOwner.findOne({ _id: req.user.id, isDeleted: { $ne: true } });
    if (!shopOwner) {
      return res.status(404).json({ success: false, message: 'Shop owner not found.' });
    }

    res.status(200).json({
      success: true,
      data: shopOwner
    });
  } catch (error) {
    console.error('Get Shop Owner Profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch profile.' });
  }
};

// Both forgot-password endpoints answer identically for registered and unregistered
// numbers. Distinguishing them turns this into an account-enumeration oracle.
const GENERIC_OTP_SENT = 'If that number is registered, an OTP has been sent to it.';

const forgotPasswordSendOtp = async (req, res) => {
  try {
    const { phone } = req.body;
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number.' });
    }

    const shopOwner = await ShopOwner.findOne({ phone: cleanPhone, isDeleted: { $ne: true } });
    if (!shopOwner) {
      // Same response and status as the success path -- see GENERIC_OTP_SENT above.
      return res.status(200).json({ success: true, message: GENERIC_OTP_SENT });
    }

    const allowed = await checkRateLimit(cleanPhone);
    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: 'Too many OTP requests. Please try again later.'
      });
    }

    const otp = generateOTP();
    await storeOTP(cleanPhone, hashOTP(otp));
    await sendSMSOTP(cleanPhone, otp);

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[DEV] Shop owner OTP for ${cleanPhone}: ${otp}`);
    }

    res.status(200).json({ success: true, message: GENERIC_OTP_SENT });
  } catch (error) {
    console.error('Forgot password send OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to send OTP.' });
  }
};

const forgotPasswordReset = async (req, res) => {
  try {
    const { phone, otp, newPassword } = req.body;
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';

    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number.' });
    }

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    // Verify against the OTP actually issued to this number. verifyOTP enforces
    // expiry and the per-number attempt limit.
    const otpResult = await verifyOTP(cleanPhone, String(otp || ''));
    if (!otpResult.success) {
      return res.status(400).json({
        success: false,
        message: otpResult.message || 'Invalid OTP.'
      });
    }

    const shopOwner = await ShopOwner.findOne({ phone: cleanPhone, isDeleted: { $ne: true } });
    if (!shopOwner) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    shopOwner.password = newPassword;
    await shopOwner.save();

    res.status(200).json({
      success: true,
      message: 'Password reset successful.'
    });
  } catch (error) {
    console.error('Forgot password reset error:', error);
    res.status(500).json({ success: false, message: 'Failed to reset password.' });
  }
};

module.exports = {
  register,
  login,
  getProfile,
  forgotPasswordSendOtp,
  forgotPasswordReset
};
