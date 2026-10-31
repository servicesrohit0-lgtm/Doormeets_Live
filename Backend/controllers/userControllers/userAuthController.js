const User = require('../../models/User');
const bcrypt = require('bcryptjs');
const { notifyUserLogin } = require('../../services/whatsappNotify');
const { generateTokenPair, verifyRefreshToken, verifyAccessToken, generateVerificationToken, verifyVerificationToken } = require('../../utils/tokenService');
const { generateOTP, hashOTP, storeOTP, verifyOTP, checkRateLimit } = require('../../utils/redisOtp.util');
const { sendOTP: sendSMSOTP } = require('../../services/smsService');
const { sendOTPEmail, sendWelcomeEmail } = require('../../services/emailService');
const { USER_ROLES } = require('../../utils/constants');
const { validationResult } = require('express-validator');

/**
 * Send OTP for user registration/login
 */
const sendOTP = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { phone, email } = req.body;

    // 1. Rate limit check
    const allowed = await checkRateLimit(phone);
    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: 'Too many OTP requests. Please try again after 10 minutes.'
      });
    }

    // 2. Generate OTP
    const otp = generateOTP();
    const otpHash = hashOTP(otp);

    // 3. Store OTP (Redis primary, MongoDB fallback)
    await storeOTP(phone, otpHash);

    // 4. Send OTP via SMS
    const smsResult = await sendSMSOTP(phone, otp);

    // Log OTP in development mode only (NEVER in production)
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[DEV] OTP for ${phone}: ${otp}`);
    }

    // 5. Optional: Send email notification if email provided
    if (email) {
      await sendOTPEmail(email, otp, 'verification');
    }

    // Check if SMS failed
    if (!smsResult.success) {
      console.warn(`[OTP] SMS failed for ${phone}, but OTP stored for manual entry`);
    }

    res.status(200).json({
      success: true,
      message: 'OTP sent successfully',
      token: 'verification-pending' // Required by frontend to allow login
    });
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send OTP. Please try again.'
    });
  }
};

/**
 * Verify OTP and Check User Status (Unified Login/Signup Entry)
 */
const verifyLogin = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0].msg,
        errors: errors.array()
      });
    }

    const { phone, otp } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);

    // 1. Verify OTP
    const verification = await verifyOTP(cleanPhone, otp);
    if (!verification.success) {
      return res.status(400).json({
        success: false,
        message: verification.message
      });
    }

    // 2. Check if user exists
    const user = await User.findOne({ 
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true } 
    });

    if (user) {
      // EXISTING USER -> LOGIN
      if (!user.isActive) {
        return res.status(403).json({
          success: false,
          message: 'Your account has been deactivated.'
        });
      }

      // SINGLE DEVICE LOGIN: Update Session ID & Clear OLD FCM tokens
      const loginSessionId = Date.now().toString();
      await User.findByIdAndUpdate(user._id, { 
        loginSessionId,
        $set: { fcmTokens: [], fcmTokenMobile: [] } // Clear all old tokens
      });
      notifyUserLogin(user); // WhatsApp message (test-gated, never blocks the login)
      
      const tokens = generateTokenPair({
        userId: user._id,
        role: USER_ROLES.USER,
        loginSessionId
      });

      return res.status(200).json({
        success: true,
        isNewUser: false,
        message: 'Login successful',
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          isPhoneVerified: user.isPhoneVerified,
          isEmailVerified: user.isEmailVerified,
          hasPasscode: Boolean(user.hasPasscode)
        },
        ...tokens
      });

    } else {
      // NEW USER -> RETURN VERIFICATION TOKEN
      const verificationToken = generateVerificationToken(phone);

      return res.status(200).json({
        success: true,
        isNewUser: true,
        message: 'OTP verified. Please complete registration.',
        verificationToken
      });
    }

  } catch (error) {
    console.error('Verify Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Verification failed. Please try again.'
    });
  }
};

/**
 * Register user with Verification Token (No OTP required again)
 */
const register = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const mongoose = require('mongoose');
    const { name, email, verificationToken } = req.body;
    let phone = req.body.phone;

    // Verify token if provided (New Flow)
    if (verificationToken) {
      const verifiedPhone = verifyVerificationToken(verificationToken);
      if (!verifiedPhone) {
        return res.status(400).json({
          success: false,
          message: 'Invalid or expired verification session. Please verify phone again.'
        });
      }
      phone = verifiedPhone; // Trust the token's phone number
    } else {
      // Fallback to legacy OTP flow (if needed, but discouraged)
      if (!req.body.otp) {
        return res.status(400).json({ success: false, message: 'Verification token or OTP required.' });
      }
      const verification = await verifyOTP(phone, req.body.otp);
      if (!verification.success) {
        return res.status(400).json({ success: false, message: verification.message });
      }
    }

    // Check if user already exists
    const existingUser = await User.findOne({ phone });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User already exists. Please login.'
      });
    }

    // Generate unique referral code for the new user
    let generatedReferralCode;
    let isUnique = false;
    let attempts = 0;
    while (!isUnique && attempts < 10) {
      const randStr = Math.random().toString(36).substring(2, 8).toUpperCase();
      generatedReferralCode = `DM-${randStr}`;
      const existingCode = await User.findOne({ referralCode: generatedReferralCode });
      if (!existingCode) {
        isUnique = true;
      }
      attempts++;
    }

    // Process referral input if provided
    let referredBy = null;
    let referralStatus = 'none';
    let refereeRewardAmount = 0;

    if (req.body.referralCode) {
      const referrer = await User.findOne({ referralCode: req.body.referralCode.trim().toUpperCase() });
      if (referrer) {
        referredBy = referrer._id;
        referralStatus = 'pending';

        const Settings = mongoose.model('Settings');
        const globalSettings = await Settings.findOne({ type: 'global' }).lean();
        refereeRewardAmount = globalSettings?.referralRewardReferee !== undefined ? globalSettings.referralRewardReferee : 100;
      } else {
        return res.status(400).json({
          success: false,
          message: 'The referral code you entered is invalid. Please check the code or leave it blank.'
        });
      }
    }

    // Create user
    const user = await User.create({
      name,
      email: email || null,
      phone,
      isPhoneVerified: true,
      isEmailVerified: email ? false : true,
      referralCode: generatedReferralCode,
      referredBy,
      referralStatus
    });

    // Award welcome/referee bonus
    if (referredBy && refereeRewardAmount > 0) {
      await User.findByIdAndUpdate(user._id, {
        $inc: { 'wallet.balance': refereeRewardAmount }
      });

      // Log Transaction for referee
      const Transaction = mongoose.model('Transaction');
      await Transaction.create({
        userId: user._id,
        type: 'credit',
        amount: refereeRewardAmount,
        status: 'completed',
        paymentMethod: 'system',
        description: `Welcome Bonus: Sign up reward for using referral code: ${req.body.referralCode.trim().toUpperCase()}`,
        balanceBefore: 0,
        balanceAfter: refereeRewardAmount
      });

      // Send notification to referee
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        await createNotification({
          userId: user._id,
          type: 'referral_earned',
          title: 'Welcome Reward Credited! 🎁',
          message: `Congratulations! You received a sign-up reward of ₹${refereeRewardAmount} in your wallet for joining via referral code.`,
          relatedId: user._id,
          relatedType: 'user',
          pushData: {
            type: 'referral_earned',
            link: '/user/rewards'
          }
        });
      } catch (err) {
        console.error('[Referral] Error sending notification to referee on signup:', err);
      }
    }

    // Send Welcome Email
    if (email) {
      sendWelcomeEmail(email, name).catch(err => console.error(err));
    }

    // Generate JWT tokens with session
    const loginSessionId = Date.now().toString();
    await User.findByIdAndUpdate(user._id, { loginSessionId });
    notifyUserLogin(user); // WhatsApp message (test-gated, never blocks the registration)

    const tokens = generateTokenPair({
      userId: user._id,
      role: USER_ROLES.USER,
      loginSessionId
    });

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        isPhoneVerified: user.isPhoneVerified,
        isEmailVerified: user.isEmailVerified
      },
      ...tokens
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Registration failed. Please try again.'
    });
  }
};

/**
 * Login user with OTP
 */
const login = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { phone, otp } = req.body;

    // Verify OTP (checks Redis first, falls back to MongoDB)
    const verification = await verifyOTP(phone, otp);
    if (!verification.success) {
      return res.status(400).json({
        success: false,
        message: verification.message
      });
    }

    // Find user
    const user = await User.findOne({ phone, isDeleted: { $ne: true } });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found. Please sign up first.'
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    // SINGLE DEVICE LOGIN: Update Session ID & Clear OLD FCM tokens
    const loginSessionId = Date.now().toString();
    await User.findByIdAndUpdate(user._id, { 
      loginSessionId,
      $set: { fcmTokens: [], fcmTokenMobile: [] } // Clear all old tokens
    });

    const tokens = generateTokenPair({
      userId: user._id,
      role: USER_ROLES.USER,
      loginSessionId
    });

    res.status(200).json({
      success: true,
      message: 'Login successful',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        isPhoneVerified: user.isPhoneVerified,
        isEmailVerified: user.isEmailVerified
      },
      ...tokens
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed. Please try again.'
    });
  }
};

/**
 * Logout user
 */
const logout = async (req, res) => {
  try {
    const { platform = 'web' } = req.body;

    // Clear FCM tokens based on platform and reset session
    if (req.user && req.user.id) {
      const updateQuery = platform === 'mobile'
        ? { $set: { fcmTokenMobile: [], loginSessionId: null } }
        : { $set: { fcmTokens: [], loginSessionId: null } };

      await User.findByIdAndUpdate(req.user.id, updateQuery);
      console.log(`[AUTH] ✅ ${platform} session & tokens cleared for user: ${req.user.id}`);
    }

    res.status(200).json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Logout failed'
    });
  }
};

/**
 * Refresh Access Token
 */
const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token is required'
      });
    }

    // Verify refresh token
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired refresh token'
      });
    }

    // Check if user exists
    const user = await User.findOne({ _id: decoded.userId, isDeleted: { $ne: true } });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Check status
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Account is not active'
      });
    }

    // Verify Session ID
    if (process.env.NODE_ENV === 'production' && decoded.loginSessionId !== user.loginSessionId) {
      return res.status(401).json({ success: false, message: 'LoggedIn on another device.' });
    }

    // Generate new token pair
    const tokens = generateTokenPair({
      userId: user._id,
      role: USER_ROLES.USER,
      loginSessionId: user.loginSessionId
    });

    res.status(200).json({
      success: true,
      message: 'Token refreshed successfully',
      ...tokens
    });
  } catch (error) {
    console.error('Refresh token error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to refresh token'
    });
  }
};

/**
 * Check User Status & Passcode Existence
 */
const checkStatus = async (req, res) => {
  try {
    const { phone } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Valid 10-digit phone number is required' });
    }

    const user = await User.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    });

    if (!user) {
      return res.status(200).json({
        success: true,
        exists: false,
        hasPasscode: false
      });
    }

    return res.status(200).json({
      success: true,
      exists: true,
      hasPasscode: Boolean(user.hasPasscode)
    });
  } catch (error) {
    console.error('Check status error:', error);
    res.status(500).json({ success: false, message: 'Failed to check status' });
  }
};

/**
 * Login with Passcode
 */
const loginWithPasscode = async (req, res) => {
  try {
    const { phone, passcode } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);

    if (!cleanPhone || !passcode) {
      return res.status(400).json({ success: false, message: 'Phone and Passcode are required' });
    }

    const user = await User.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    }).select('+passcode');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found. Please sign up.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated.' });
    }

    if (!user.hasPasscode || !user.passcode) {
      return res.status(400).json({ success: false, message: 'No passcode set. Please login via OTP first.' });
    }

    const isMatch = await user.comparePasscode(passcode);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Incorrect passcode. Please try again.' });
    }

    const loginSessionId = Date.now().toString();
    await User.findByIdAndUpdate(user._id, {
      loginSessionId,
      $set: { fcmTokens: [], fcmTokenMobile: [] }
    });
    notifyUserLogin(user); // WhatsApp message (test-gated, never blocks the login)

    const tokens = generateTokenPair({
      userId: user._id,
      role: USER_ROLES.USER,
      loginSessionId
    });

    res.status(200).json({
      success: true,
      message: 'Login successful',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        isPhoneVerified: user.isPhoneVerified,
        isEmailVerified: user.isEmailVerified,
        hasPasscode: true
      },
      ...tokens
    });
  } catch (error) {
    console.error('Login with passcode error:', error);
    res.status(500).json({ success: false, message: 'Passcode login failed. Please try again.' });
  }
};

/**
 * Set or Update Passcode
 */
const setPasscode = async (req, res) => {
  try {
    const { passcode, phone, userId } = req.body;

    if (!passcode || String(passcode).trim().length < 4) {
      return res.status(400).json({ success: false, message: 'Passcode must be at least 4 digits' });
    }

    let targetUser = null;
    let reqId = req.userId || req.user?.id || req.user?._id;

    if (!reqId && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      try {
        const token = req.headers.authorization.split(' ')[1];
        const decoded = verifyAccessToken(token);
        if (decoded && decoded.userId) {
          reqId = decoded.userId;
        }
      } catch (e) {}
    }

    if (reqId) {
      targetUser = await User.findById(reqId);
    } else if (userId) {
      targetUser = await User.findById(userId);
    } else if (phone) {
      const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
      targetUser = await User.findOne({
        $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
        isDeleted: { $ne: true }
      });
    }

    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPasscode = await bcrypt.hash(String(passcode).trim(), salt);

    await User.findByIdAndUpdate(targetUser._id, {
      $set: {
        passcode: hashedPasscode,
        hasPasscode: true
      }
    });

    res.status(200).json({
      success: true,
      message: 'Passcode set successfully',
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        phone: targetUser.phone,
        hasPasscode: true
      }
    });
  } catch (error) {
    console.error('Set passcode error:', error);
    res.status(500).json({ success: false, message: 'Failed to set passcode' });
  }
};

module.exports = {
  sendOTP,
  verifyLogin,
  register,
  login,
  logout,
  refreshToken,
  checkStatus,
  loginWithPasscode,
  setPasscode
};
