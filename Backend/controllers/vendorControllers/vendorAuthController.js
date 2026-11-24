const Vendor = require('../../models/Vendor');
const Worker = require('../../models/Worker');
const bcrypt = require('bcryptjs');
const { generateOTP, hashOTP, storeOTP, verifyOTP, checkRateLimit } = require('../../utils/redisOtp.util');
const { generateTokenPair, verifyRefreshToken, verifyAccessToken, generateVerificationToken, verifyVerificationToken } = require('../../utils/tokenService');
const { sendOTP: sendSMSOTP } = require('../../services/smsService');
const cloudinaryService = require('../../services/cloudinaryService');
const { USER_ROLES, VENDOR_STATUS } = require('../../utils/constants');
const { validationResult } = require('express-validator');

/**
 * Send OTP for vendor registration/login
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

    const { phone } = req.body;
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';

    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number format.' });
    }

    // Run Vendor + Worker lookups in PARALLEL (was sequential — 2x slower)
    const [actor, workerActor] = await Promise.all([
      Vendor.findOne({ phone: cleanPhone, isDeleted: { $ne: true } }).select('_id phone approvalStatus isActive status vendorId'),
      Worker.findOne({ phone: cleanPhone, isDeleted: { $ne: true } }).select('_id phone status vendorId isDeleted')
    ]);

    let isWorker = false;
    let resolvedActor = actor;
    if (!actor && workerActor) {
      resolvedActor = workerActor;
      isWorker = true;
    } else if (actor && actor.approvalStatus === VENDOR_STATUS.PENDING && workerActor && workerActor.vendorId) {
      // Same tie-break as verifyLogin below — an abandoned pending vendor signup shouldn't
      // permanently block a real, actively-linked worker account on the same phone.
      resolvedActor = workerActor;
      isWorker = true;
    }

    // User requested: If not registered, do not send OTP, tell them to register first.
    if (!resolvedActor) {
      return res.status(404).json({
        success: false,
        message: 'Number not registered. Please register first.'
      });
    }

    if (isWorker) {
      if (!resolvedActor.vendorId) {
        return res.status(403).json({ success: false, message: 'Account not linked to any vendor.' });
      }
      if (resolvedActor.status === 'inactive' || resolvedActor.status === 'suspended') {
        return res.status(403).json({ success: false, message: 'Account restricted.' });
      }
    } else {
      if (resolvedActor.approvalStatus === VENDOR_STATUS.REJECTED || resolvedActor.approvalStatus === VENDOR_STATUS.SUSPENDED) {
        return res.status(403).json({ success: false, message: 'Account restricted.' });
      }
    }

    // 1. Rate limit check
    const allowed = await checkRateLimit(cleanPhone);
    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: 'Too many OTP requests. Please try again after 10 minutes.'
      });
    }

    // 2. Generate OTP
    const otp = generateOTP(cleanPhone);
    const otpHash = hashOTP(otp);

    // 3. Store OTP (Redis primary, MongoDB fallback)
    await storeOTP(cleanPhone, otpHash);

    // 4. Send OTP via SMS
    const smsResult = await sendSMSOTP(cleanPhone, otp);

    // Log OTP in development mode only (NEVER in production)
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[DEV] Vendor OTP for ${phone}: ${otp}`);
    }

    if (!smsResult.success) {
      console.warn(`[OTP] SMS failed for vendor ${phone}, but OTP stored`);
    }


    res.status(200).json({
      success: true,
      message: 'OTP sent successfully',
      token: 'verification-pending'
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
 * Send OTP for a brand-new vendor registration — unlike sendOTP above (login), this
 * deliberately does NOT require an existing Vendor/Worker record, since a first-time
 * registrant has none yet. If the number IS already registered, send them to login instead
 * of letting them create a duplicate account.
 */
const sendRegisterOTP = async (req, res) => {
  try {
    const { phone } = req.body;
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';

    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number format.' });
    }

    const [existingVendor, existingWorker, deletedVendor] = await Promise.all([
      Vendor.findOne({ phone: cleanPhone, isDeleted: { $ne: true } }).select('_id'),
      Worker.findOne({ phone: cleanPhone, isDeleted: { $ne: true } }).select('_id'),
      Vendor.findOne({ phone: cleanPhone, isDeleted: true }).select('_id')
    ]);

    if (existingVendor || existingWorker) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_REGISTERED',
        message: 'This phone number is already registered. Please login instead.'
      });
    }

    // A deleted account stays on file (its history is reviewed in Deleted Accounts) and keeps its number,
    // so that number cannot start a second account. Say so now, not after the partner has filled the form.
    if (deletedVendor) {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_DELETED',
        message: 'This mobile number belonged to an account that was deleted, so it cannot be registered again. Please contact Doormeets support.'
      });
    }

    const allowed = await checkRateLimit(cleanPhone);
    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: 'Too many OTP requests. Please try again after 10 minutes.'
      });
    }

    const otp = generateOTP(cleanPhone);
    const otpHash = hashOTP(otp);
    await storeOTP(cleanPhone, otpHash);
    const smsResult = await sendSMSOTP(cleanPhone, otp);

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[DEV] Vendor registration OTP for ${cleanPhone}: ${otp}`);
    }
    if (!smsResult.success) {
      console.warn(`[OTP] SMS failed for vendor registration ${cleanPhone}, but OTP stored`);
    }

    res.status(200).json({ success: true, message: 'OTP sent successfully' });
  } catch (error) {
    console.error('Send registration OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to send OTP. Please try again.' });
  }
};

/**
 * Verify the OTP sent by sendRegisterOTP and hand back a short-lived verification token —
 * the registration form submits this token instead of the raw phone/OTP, so `register` can
 * trust the phone was actually verified without re-checking Redis/Mongo OTP state itself.
 */
const verifyRegisterOTP = async (req, res) => {
  try {
    const { phone, otp } = req.body;
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';

    if (!cleanPhone || !otp) {
      return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
    }

    const verification = await verifyOTP(cleanPhone, otp);
    if (!verification.success) {
      return res.status(400).json({ success: false, message: verification.message });
    }

    // the registration is a long form: the phone proof lasts an hour, not the usual 15 minutes
    const verificationToken = generateVerificationToken(cleanPhone, '60m');
    res.status(200).json({
      success: true,
      message: 'Phone number verified',
      verificationToken
    });
  } catch (error) {
    console.error('Verify registration OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify OTP. Please try again.' });
  }
};

/**
 * Verify OTP and Check Vendor Status (Unified Login/Signup Entry)
 */
const verifyLogin = async (req, res) => {
  try {
    console.time('verifyLogin-total');
    const { phone, otp } = req.body;

    console.time('verifyLogin-otp');

    // 1. Verify OTP
    const verification = await verifyOTP(phone, otp);
    if (!verification.success) {
      return res.status(400).json({
        success: false,
        message: verification.message
      });
    }
    console.timeEnd('verifyLogin-otp');

    // 2. Run Vendor + Worker lookups in PARALLEL (was sequential — 2x slower)
    console.time('verifyLogin-db');
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const [vendor, workerDoc] = await Promise.all([
      Vendor.findOne({ phone: cleanPhone, isDeleted: { $ne: true } })
        .select('_id name email phone businessName service categories approvalStatus isSubscriptionActive subscription referralCode isActive isOnline fcmTokens fcmTokenMobile loginSessionId training'),
      Worker.findOne({ phone: cleanPhone, isDeleted: { $ne: true } })
        .select('_id name phone email status vendorId isDeleted')
    ]);
    console.timeEnd('verifyLogin-db');

    // A phone can end up matching BOTH collections — e.g. someone started a vendor signup and
    // abandoned it (approvalStatus stays 'pending' forever), then that same number was later
    // added as a worker under a different vendor. Vendor otherwise always wins below; that's
    // correct once a vendor is actually approved/rejected/suspended (a real, resolved identity),
    // but a permanently-pending, never-touched vendor application shouldn't block the worker
    // account that's actually in active use on this number.
    const treatAsWorker = vendor && vendor.approvalStatus === VENDOR_STATUS.PENDING && workerDoc && workerDoc.vendorId;

    if (vendor && !treatAsWorker) {
      // EXISTING VENDOR

      // Lazily expire the subscription right here so a vendor who logs in fresh after their
      // `duration`-day plan has run out gets routed straight to the subscription page, instead
      // of landing on the dashboard first and only getting bounced once they hit a
      // checkSubscription-gated API call.
      if (vendor.isSubscriptionActive && vendor.subscription?.endDate && new Date(vendor.subscription.endDate) < new Date()) {
        vendor.isSubscriptionActive = false;
        if (vendor.subscription) vendor.subscription.status = 'expired';
        await Vendor.findByIdAndUpdate(vendor._id, {
          isSubscriptionActive: false,
          'subscription.status': 'expired'
        });
      }

      // A vendor cannot go/stay online until their subscription is active AND their
      // training video + test is completed. Force the toggle off at login time so a
      // vendor who never finished these steps never lands on the dashboard "online".
      const isEligibleToBeOnline = vendor.isSubscriptionActive && vendor.training?.status === 'completed';
      if (!isEligibleToBeOnline && vendor.isOnline) {
        vendor.isOnline = false;
        await Vendor.findByIdAndUpdate(vendor._id, {
          isOnline: false,
          availability: 'OFFLINE',
          availabilityStatus: 'OFFLINE'
        });
      }

      // Check status checks (Login Logic)
      if (vendor.approvalStatus === VENDOR_STATUS.REJECTED) {
        return res.status(200).json({
          success: true,
          message: 'Your account application has been rejected.',
          vendor: {
            adminApproval: 'rejected',
            rejectedReason: vendor.rejectedReason || 'Your application did not meet our requirements.'
          }
        });
      }
      if (vendor.approvalStatus === VENDOR_STATUS.SUSPENDED) {
        return res.status(403).json({ success: false, message: 'Account suspended.' });
      }
      if (!vendor.isActive) {
        return res.status(403).json({ success: false, message: 'Account deactivated.' });
      }

      // PENDING VENDORS ARE ALLOWED TO LOGIN TO COMPLETE VERIFICATION
      if (vendor.approvalStatus === VENDOR_STATUS.PENDING) {
        // Proceed to generate tokens
      }

      // SINGLE DEVICE LOGIN: Update Session ID & Clear OLD FCM tokens
      console.time('verifyLogin-update');
      const loginSessionId = Date.now().toString();

      // POLYGON GEOCONTEXT FOR VENDOR LOGIN
      let zoneStatus = { inZone: true };
      const reqLat = req.body.lat !== undefined ? parseFloat(req.body.lat) : null;
      const reqLng = req.body.lng !== undefined ? parseFloat(req.body.lng) : null;

      if (reqLat !== null && reqLng !== null && !isNaN(reqLat) && !isNaN(reqLng)) {
        const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
        const matchedZone = await findZoneByLocation(reqLat, reqLng);

        let zoneUpdate = null;
        if (matchedZone) {
          zoneUpdate = matchedZone._id;
          zoneStatus.inZone = true;
          zoneStatus.zoneName = matchedZone.name;
        } else {
          zoneStatus.inZone = false;
          const nearestZone = await findNearestZone(reqLat, reqLng);
          if (nearestZone) {
            zoneStatus.nearestZone = {
              name: nearestZone.name,
              distanceKm: nearestZone.distanceKm
            };
          }
        }

        await Vendor.findByIdAndUpdate(vendor._id, {
          loginSessionId,
          location: { lat: reqLat, lng: reqLng, updatedAt: new Date() },
          geoLocation: {
            type: 'Point',
            coordinates: [reqLng, reqLat]
          },
          zoneId: zoneUpdate,
          $set: { fcmTokens: [], fcmTokenMobile: [] }
        });
      } else {
        await Vendor.findByIdAndUpdate(vendor._id, {
          loginSessionId,
          $set: { fcmTokens: [], fcmTokenMobile: [] }
        });
        if (vendor.zoneId) {
          const Zone = require('../../models/Zone');
          const vendorZone = await Zone.findById(vendor.zoneId);
          if (vendorZone) {
            zoneStatus.inZone = true;
            zoneStatus.zoneName = vendorZone.name;
          }
        }
      }
      console.timeEnd('verifyLogin-update');

      const tokens = generateTokenPair({
        userId: vendor._id,
        role: USER_ROLES.VENDOR,
        loginSessionId
      });

      const rawServices = vendor.service && vendor.service.length > 0 ? vendor.service : (vendor.categories || []);
      const Category = require('../../models/Category');
      const resolvedServices = await Promise.all(rawServices.map(async (item) => {
        if (/^[0-9a-fA-F]{24}$/.test(item)) {
          const cat = await Category.findById(item);
          return cat ? cat.title : item;
        }
        return item;
      }));

      return res.status(200).json({
        success: true,
        isNewUser: false,
        message: 'Login successful',
        zoneStatus,
        vendor: {
          id: vendor._id,
          name: vendor.name,
          email: vendor.email,
          phone: vendor.phone,
          businessName: vendor.businessName,
          service: resolvedServices,
          approvalStatus: vendor.approvalStatus,
          isSubscriptionActive: vendor.isSubscriptionActive,
          subscription: vendor.subscription,
          referralCode: vendor.referralCode,
          // A vendor can be approvalStatus:'approved' via an admin override while training was
          // never completed — the login screen uses this to still route them through
          // /vendor/verification (which independently gates on this) instead of straight past it.
          trainingStatus: vendor.training?.status || 'not_started',
          isOnline: vendor.isOnline,
          hasPasscode: Boolean(vendor.hasPasscode)
        },
        ...tokens
      });

    } else {
      // Check if worker exists (already fetched in parallel above)
      if (workerDoc) {
        if (!workerDoc.vendorId) {
          return res.status(403).json({ success: false, message: 'Account not linked to any vendor. Please contact your vendor.' });
        }
        if (workerDoc.status === 'inactive' || workerDoc.status === 'suspended') {
          return res.status(403).json({ success: false, message: 'Account suspended or inactive. Please contact your vendor.' });
        }

        const loginSessionId = Date.now().toString();
        const tokens = generateTokenPair({
          userId: workerDoc._id,
          role: USER_ROLES.WORKER,
          loginSessionId
        });

        return res.status(200).json({
          success: true,
          isNewUser: false,
          isWorker: true,
          message: 'Worker login successful',
          worker: {
            id: workerDoc._id,
            name: workerDoc.name,
            phone: workerDoc.phone,
            email: workerDoc.email,
            status: workerDoc.status,
            vendorId: workerDoc.vendorId,
            approvalStatus: 'approved',
            isSubscriptionActive: true
          },
          ...tokens
        });
      }

      // NEW VENDOR -> RETURN VERIFICATION TOKEN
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
 * Register vendor with Verification Token (Service/Category Removed)
 */
const register = async (req, res) => {
  try {
    const errors = validationResult(req);
    // Ignore service validation error if present (since removed)
    const validErrors = errors.array().filter(e => e.path !== 'service');

    if (validErrors.length > 0) {
      console.log('[REGISTER] Validation errors:', validErrors);
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validErrors
      });
    }

    const { name, businessName, professionId, professionIds, verificationToken } = req.body;
    let phone = req.body.phone;
    phone = phone.replace(/\D/g, '').slice(-10);

    // Phone must be OTP-verified before an account can be created — via a verificationToken
    // from verifyRegisterOTP (preferred), or a raw otp verified inline as a fallback. Either
    // way, the phone this account is created under comes from the verified source, not the
    // untrusted form field, so a vendor can't register under a number they never proved they own.
    if (verificationToken) {
      const verifiedPhone = verifyVerificationToken(verificationToken);
      if (!verifiedPhone) {
        return res.status(400).json({
          success: false,
          message: 'Invalid or expired verification session. Please verify your phone again.'
        });
      }
      phone = verifiedPhone;
    } else {
      if (!req.body.otp) {
        return res.status(400).json({ success: false, message: 'Please verify your phone number with OTP before registering.' });
      }
      const verification = await verifyOTP(phone, req.body.otp);
      if (!verification.success) {
        return res.status(400).json({ success: false, message: verification.message });
      }
    }

    // Optional alternate number — must be a valid 10-digit mobile and different from the real one.
    let alternatePhone = null;
    if (req.body.alternatePhone) {
      alternatePhone = String(req.body.alternatePhone).replace(/\D/g, '').slice(-10);
      if (!/^[6-9]\d{9}$/.test(alternatePhone)) {
        return res.status(400).json({ success: false, message: 'Alternate number must be a valid 10-digit mobile number.' });
      }
      if (alternatePhone === phone) {
        return res.status(400).json({ success: false, message: 'Alternate number cannot be the same as your phone number.' });
      }
    }

    // Check existing (using sanitized, verified phone)
    const existing = await Vendor.findOne({ phone });
    if (existing && existing.isDeleted) {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_DELETED',
        message: 'This mobile number belonged to an account that was deleted, so it cannot be registered again. Please contact Doormeets support.'
      });
    }
    if (existing) {
      console.log('[REGISTER] Conflict found: Phone');
      return res.status(400).json({
        success: false,
        message: 'Phone number already registered.',
        isPhoneConflict: true
      });
    }

    // Partner registration: the city and the zones the partner asked for (assigned only when admin approves),
    // and an optional GST number. Both are checked here, never trusted from the form.
    let registrationCityId = null;
    let requestedZoneIds = [];
    if (req.body.cityId || (Array.isArray(req.body.zoneIds) && req.body.zoneIds.length)) {
      const City = require('../../models/City');
      const Zone = require('../../models/Zone');
      const cityDoc = await City.findOne({ _id: req.body.cityId, isActive: true }).select('registrationZoneIds').lean().catch(() => null);
      const wanted = Array.isArray(req.body.zoneIds) ? [...new Set(req.body.zoneIds.map(String))] : [];
      const allowed = new Set(((cityDoc && cityDoc.registrationZoneIds) || []).map(String));
      if (!cityDoc || wanted.length === 0 || wanted.some(z => !allowed.has(z))) {
        return res.status(400).json({ success: false, message: 'Please select a valid city and zone.' });
      }
      const activeZones = await Zone.countDocuments({ _id: { $in: wanted }, isActive: true });
      if (activeZones !== wanted.length) {
        return res.status(400).json({ success: false, message: 'One of the selected zones is not available.' });
      }
      registrationCityId = cityDoc._id;
      requestedZoneIds = wanted;
    }
    let gstin = null;
    if (req.body.gstin) {
      gstin = String(req.body.gstin).trim().toUpperCase();
      const { GSTIN_REGEX } = require('../../utils/partnerRegistration');
      if (!GSTIN_REGEX.test(gstin)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid 15-character GST number.' });
      }
    }

    // Process Professions
    const professionIdsToProcess = [];
    if (professionIds && Array.isArray(professionIds) && professionIds.length > 0) {
      professionIdsToProcess.push(...professionIds);
    } else if (professionId) {
      professionIdsToProcess.push(professionId);
    }

    let finalCategories = [];
    if (professionIdsToProcess.length > 0) {
      const Profession = require('../../models/Profession');
      const professionDataList = await Profession.find({ _id: { $in: professionIdsToProcess } });
      const catSet = new Set();
      professionDataList.forEach(p => {
        if (p.categories && p.categories.length > 0) {
          p.categories.forEach(c => catSet.add(c.toString()));
        }
      });
      finalCategories = Array.from(catSet);
    }

    // Calculate Police Verification Due Date
    const Settings = require('../../models/Settings');
    let policeVerificationDays = 7;
    try {
      const settings = await Settings.findOne({ type: 'global' });
      if (settings && settings.policeVerificationDays) {
        policeVerificationDays = settings.policeVerificationDays;
      }
    } catch (err) {
      console.error('Error fetching settings for PV days:', err);
    }
    const pvDueDate = new Date();
    pvDueDate.setDate(pvDueDate.getDate() + policeVerificationDays);

    // Generate unique referral code
    let referralCode;
    let codeExists = true;
    while (codeExists) {
      const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
      referralCode = `VN-${rand}`;
      const found = await Vendor.findOne({ referralCode });
      if (!found) codeExists = false;
    }

    // Process input referral code
    let referredByShopOwner = null;
    let referredByVendor = null;
    if (req.body.referralCode) {
      const inputRefCode = req.body.referralCode.trim().toUpperCase();
      const ShopOwner = require('../../models/ShopOwner');

      // Look up Shop Owner first
      const shop = await ShopOwner.findOne({ referralCode: inputRefCode });
      if (shop) {
        referredByShopOwner = shop._id;
      } else {
        // Look up Vendor next
        const referrerVendor = await Vendor.findOne({ referralCode: inputRefCode });
        if (referrerVendor) {
          referredByVendor = referrerVendor._id;
        } else {
          return res.status(400).json({
            success: false,
            message: 'Invalid referral code.'
          });
        }
      }
    }

    let finalSubCategories = [];
    let finalBrands = [];
    if (finalCategories.length > 0) {
      try {
        const SubCategory = require('../../models/SubCategory');
        const Brand = require('../../models/Brand');

        const subs = await SubCategory.find({ categoryId: { $in: finalCategories } });
        finalSubCategories = subs.map(s => s._id.toString());

        const brs = await Brand.find({
          $or: [
            { categoryIds: { $in: finalCategories } },
            { categoryId: { $in: finalCategories } }
          ]
        });
        finalBrands = brs.map(b => b._id.toString());
      } catch (err) {
        console.error('Error fetching subcategories/brands for registration:', err);
      }
    }

    // Create Vendor Record
    const vendor = await Vendor.create({
      name,
      businessName: businessName ? String(businessName).trim() : null,
      phone,
      alternatePhone,
      professions: professionIdsToProcess,
      categories: finalCategories,
      service: finalCategories,
      subCategories: finalSubCategories,
      brands: finalBrands,
      approvalStatus: VENDOR_STATUS.PENDING,
      isActive: true, // Allow them to attempt login but blocked by PENDING status
      settings: { serviceRange: 15 },
      policeVerification: {
        status: 'pending',
        dueDate: pvDueDate
      },
      referralCode,
      referredByShopOwner,
      referredByVendor,
      gstin,
      registrationCityId,
      requestedZoneIds
    });

    // Notify Admins (Non-blocking)
    (async () => {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        const Admin = require('../../models/Admin');
        const admins = await Admin.find({ role: { $in: ['SUPER_ADMIN', 'super_admin', 'ZONE_ADMIN', 'zone_admin', 'CITY_ADMIN', 'city_admin'] } });

        const notificationData = {
          type: 'new_vendor_registration',
          title: 'New Vendor Registration',
          message: `A new vendor ${name} (${phone}) has registered and is awaiting approval.`,
          relatedId: vendor._id,
          relatedType: 'vendor'
        };

        await Promise.all(admins.map(admin =>
          createNotification({ ...notificationData, adminId: admin._id })
        ));

        // Emit real-time socket event to all connected admin clients
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) {
          io.to('all_admins').emit('new_vendor_registered', {
            vendorId: vendor._id,
            name: vendor.name,
            phone: vendor.phone,
            businessName: vendor.businessName,
            createdAt: vendor.createdAt
          });
        }
      } catch (e) {
        console.error('Non-blocking admin notification error:', e);
      }
    })();

    // Generate JWT tokens
    const loginSessionId = Date.now().toString();
    vendor.loginSessionId = loginSessionId;
    await vendor.save();

    const tokens = generateTokenPair({
      userId: vendor._id,
      role: USER_ROLES.VENDOR,
      loginSessionId
    });

    res.status(201).json({
      success: true,
      message: 'Registration successful!',
      vendor: {
        id: vendor._id,
        name: vendor.name,
        phone: vendor.phone,
        approvalStatus: vendor.approvalStatus,
        isSubscriptionActive: vendor.isSubscriptionActive,
        subscription: vendor.subscription,
        referralCode: vendor.referralCode
      },
      ...tokens
    });

  } catch (error) {
    console.error('Vendor registration error:', error);
    res.status(500).json({
      success: false,
      message: `Registration failed. Error: ${error.message}`
    });
  }
};

/**
 * Login vendor with OTP (only if approved)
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

    // Find vendor
    const vendor = await Vendor.findOne({ phone, isDeleted: { $ne: true } });
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found. Please sign up first.'
      });
    }

    // Check approval status
    if (vendor.approvalStatus === VENDOR_STATUS.PENDING) {
      return res.status(403).json({
        success: false,
        message: 'Your account is pending admin approval. Please wait for approval.'
      });
    }

    if (vendor.approvalStatus === VENDOR_STATUS.REJECTED) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been rejected. Please contact support.'
      });
    }

    if (vendor.approvalStatus === VENDOR_STATUS.SUSPENDED) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been suspended. Please contact support.'
      });
    }

    if (!vendor.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    // A vendor cannot go/stay online until their subscription is active AND their
    // training video + test is completed. Force the toggle off at login time so a
    // vendor who never finished these steps never lands on the dashboard "online".
    const isEligibleToBeOnline = vendor.isSubscriptionActive && vendor.training?.status === 'completed';
    if (!isEligibleToBeOnline && vendor.isOnline) {
      vendor.isOnline = false;
      await Vendor.findByIdAndUpdate(vendor._id, {
        isOnline: false,
        availability: 'OFFLINE',
        availabilityStatus: 'OFFLINE'
      });
    }

    // SINGLE DEVICE LOGIN: Update Session ID & Clear OLD FCM tokens
    const loginSessionId = Date.now().toString();

    // POLYGON GEOCONTEXT FOR VENDOR LOGIN
    let zoneStatus = { inZone: true };
    const reqLat = req.body.lat !== undefined ? parseFloat(req.body.lat) : null;
    const reqLng = req.body.lng !== undefined ? parseFloat(req.body.lng) : null;

    if (reqLat !== null && reqLng !== null && !isNaN(reqLat) && !isNaN(reqLng)) {
      const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
      const matchedZone = await findZoneByLocation(reqLat, reqLng);

      let zoneUpdate = null;
      if (matchedZone) {
        zoneUpdate = matchedZone._id;
        zoneStatus.inZone = true;
        zoneStatus.zoneName = matchedZone.name;
      } else {
        zoneStatus.inZone = false;
        const nearestZone = await findNearestZone(reqLat, reqLng);
        if (nearestZone) {
          zoneStatus.nearestZone = {
            name: nearestZone.name,
            distanceKm: nearestZone.distanceKm
          };
        }
      }

      await Vendor.findByIdAndUpdate(vendor._id, {
        loginSessionId,
        location: { lat: reqLat, lng: reqLng, updatedAt: new Date() },
        geoLocation: {
          type: 'Point',
          coordinates: [reqLng, reqLat]
        },
        zoneId: zoneUpdate,
        $set: { fcmTokens: [], fcmTokenMobile: [] }
      });
    } else {
      await Vendor.findByIdAndUpdate(vendor._id, {
        loginSessionId,
        $set: { fcmTokens: [], fcmTokenMobile: [] }
      });
      if (vendor.zoneId) {
        const Zone = require('../../models/Zone');
        const vendorZone = await Zone.findById(vendor.zoneId);
        if (vendorZone) {
          zoneStatus.inZone = true;
          zoneStatus.zoneName = vendorZone.name;
        }
      }
    }

    // Generate JWT tokens
    const tokens = generateTokenPair({
      userId: vendor._id,
      role: USER_ROLES.VENDOR,
      loginSessionId
    });

    const rawServices = vendor.service && vendor.service.length > 0 ? vendor.service : (vendor.categories || []);
    const Category = require('../../models/Category');
    const resolvedServices = await Promise.all(rawServices.map(async (item) => {
      if (/^[0-9a-fA-F]{24}$/.test(item)) {
        const cat = await Category.findById(item);
        return cat ? cat.title : item;
      }
      return item;
    }));

    res.status(200).json({
      success: true,
      message: 'Login successful',
      zoneStatus,
      vendor: {
        id: vendor._id,
        name: vendor.name,
        email: vendor.email,
        phone: vendor.phone,
        businessName: vendor.businessName,
        service: resolvedServices,
        approvalStatus: vendor.approvalStatus,
        isSubscriptionActive: vendor.isSubscriptionActive,
        subscription: vendor.subscription,
        referralCode: vendor.referralCode,
        trainingStatus: vendor.training?.status || 'not_started',
        isOnline: vendor.isOnline
      },
      ...tokens
    });
  } catch (error) {
    console.error('Vendor login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed. Please try again.'
    });
  }
};

/**
 * Logout vendor
 */
const logout = async (req, res) => {
  try {
    const { platform = 'web' } = req.body;

    // Clear FCM tokens based on platform and reset Session ID
    if (req.user && req.user.id) {
      const updateQuery = platform === 'mobile'
        ? { $set: { fcmTokenMobile: [], loginSessionId: null } }
        : { $set: { fcmTokens: [], loginSessionId: null } };

      await Vendor.findByIdAndUpdate(req.user.id, updateQuery);
      console.log(`[AUTH] ✅ ${platform} session & tokens cleared for vendor: ${req.user.id}`);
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

    // Handle both vendor and worker tokens (workers login via vendor login page)
    if (decoded.role === USER_ROLES.WORKER) {
      // Worker token refresh
      const workerDoc = await Worker.findOne({ _id: decoded.userId, isDeleted: { $ne: true } });
      if (!workerDoc) {
        return res.status(404).json({
          success: false,
          message: 'Worker not found'
        });
      }

      if (!workerDoc.vendorId) {
        return res.status(403).json({
          success: false,
          message: 'Worker account is not linked to any vendor'
        });
      }
      if (workerDoc.status === 'inactive' || workerDoc.status === 'suspended') {
        return res.status(403).json({
          success: false,
          message: 'Worker account is inactive or suspended'
        });
      }

      const tokens = generateTokenPair({
        userId: workerDoc._id,
        role: USER_ROLES.WORKER,
        loginSessionId: decoded.loginSessionId
      });

      return res.status(200).json({
        success: true,
        message: 'Token refreshed successfully',
        ...tokens
      });
    }

    // Vendor token refresh (default)
    const vendor = await Vendor.findOne({ _id: decoded.userId, isDeleted: { $ne: true } });
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Check status
    if (vendor.approvalStatus === 'suspended' || vendor.approvalStatus === 'rejected' || !vendor.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Account is suspended, rejected, or inactive'
      });
    }

    // Verify Session ID for Vendor
    if (process.env.NODE_ENV === 'production' && decoded.loginSessionId !== vendor.loginSessionId) {
      return res.status(401).json({
        success: false,
        message: 'Account logged in on a new device. Please login again.'
      });
    }

    // Generate new token pair with same session ID
    const tokens = generateTokenPair({
      userId: vendor._id,
      role: USER_ROLES.VENDOR,
      loginSessionId: vendor.loginSessionId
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
 * Get vendor registration/verification status
 */
const getRegistrationStatus = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const vendor = await Vendor.findById(vendorId)
      .select('approvalStatus policeVerification rejectedReason isSubscriptionActive subscription profilePhoto aadhar pan registration')
      .populate('subscription.planId', 'name');

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    // Has the vendor actually SUBMITTED their verification form (photo, Aadhaar front + back, PAN, and a police document or
    // the "admin does it" choice)? Registering only creates the account; until the form is submitted the vendor must be
    // sent back to the form, not shown "your documents are under review".
    // The step-by-step partner registration counts as submitted once its last page was sent; vendors who
    // registered the older way are judged by the documents they uploaded.
    const documentsSubmitted = !!vendor.registration?.completedAt || !!(vendor.profilePhoto && vendor.aadhar?.number && vendor.aadhar?.document && vendor.aadhar?.backDocument
      && vendor.pan?.number && vendor.pan?.document
      && (vendor.policeVerification?.documentUrl || vendor.policeVerification?.method === 'admin'));

    // isSubscriptionActive only ever flips false→true→false reactively, inside
    // checkSubscription middleware, whenever the vendor hits a gated /api/vendors/* route. This
    // endpoint is unauthenticated (used by SubscriptionSelection's polling before login even
    // completes) and was never gated, so it was reading the raw stored flag as-is — a vendor
    // whose subscription expired without visiting any gated route in the meantime would still
    // read isSubscriptionActive: true here, bouncing SubscriptionSelection straight back to the
    // dashboard (its checkActive() redirects whenever this says active) before they could ever
    // pick a plan. Compute the real current state here too, same rule as the middleware, and
    // self-heal the stored flag so the rest of the app (dashboard tile, etc.) stays in sync.
    let isSubscriptionActive = vendor.isSubscriptionActive;
    const expiryDate = vendor.subscription?.endDate;
    if (isSubscriptionActive && expiryDate && new Date(expiryDate) < new Date()) {
      isSubscriptionActive = false;
      await Vendor.findByIdAndUpdate(vendor._id, {
        isSubscriptionActive: false,
        'subscription.status': 'expired'
      });
    }

    res.status(200).json({
      success: true,
      vendor: {
        id: vendor._id,
        approvalStatus: vendor.approvalStatus,
        documentsSubmitted,
        policeVerification: vendor.policeVerification,
        rejectedReason: vendor.rejectedReason,
        isSubscriptionActive,
        subscription: isSubscriptionActive ? {
          planName: vendor.subscription?.planId?.name || null,
          endDate: vendor.subscription?.endDate || null
        } : null
      }
    });
  } catch (error) {
    console.error('Get registration status error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Check Vendor Status & Passcode Existence
 */
const checkStatus = async (req, res) => {
  try {
    const { phone } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Valid 10-digit phone number is required' });
    }

    const vendor = await Vendor.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    });

    if (vendor) {
      // A partner who has sent the whole registration and is only waiting for the admin needs no OTP: the login
      // page shows them the "under review" screen straight away. An OTP is asked once they are approved.
      // Only the status is returned here, nothing else about the account.
      const submitted = !!vendor.registration?.completedAt || !!(vendor.profilePhoto && vendor.aadhar?.number && vendor.aadhar?.document && vendor.aadhar?.backDocument
        && vendor.pan?.number && vendor.pan?.document
        && (vendor.policeVerification?.documentUrl || vendor.policeVerification?.method === 'admin'));
      const awaitingApproval = submitted && ['pending', 'under_review'].includes(vendor.approvalStatus);
      return res.status(200).json({
        success: true,
        exists: true,
        hasPasscode: Boolean(vendor.hasPasscode),
        approvalStatus: vendor.approvalStatus,
        awaitingApproval,
        pvMethod: awaitingApproval ? (vendor.policeVerification?.method || 'self') : undefined
      });
    }

    // A phone can also belong to a Worker, not just a Vendor — this was previously Vendor-only,
    // so login.jsx's passcode step could never trigger for a worker phone number even after they
    // set one; it silently fell through to OTP every time.
    const worker = await Worker.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    });

    if (worker) {
      return res.status(200).json({
        success: true,
        exists: true,
        hasPasscode: Boolean(worker.hasPasscode)
      });
    }

    return res.status(200).json({
      success: true,
      exists: false,
      hasPasscode: false
    });
  } catch (error) {
    console.error('Vendor check status error:', error);
    res.status(500).json({ success: false, message: 'Failed to check status' });
  }
};

/**
 * Login Vendor with Passcode
 */
const loginWithPasscode = async (req, res) => {
  try {
    const { phone, passcode, lat, lng } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);

    if (!cleanPhone || !passcode) {
      return res.status(400).json({ success: false, message: 'Phone and Passcode are required' });
    }

    const vendor = await Vendor.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    }).select('+passcode');

    if (!vendor) {
      // A phone can also belong to a Worker — this whole function used to be Vendor-only, so a
      // worker who'd set a passcode always got 404'd here regardless of how correct it was.
      const worker = await Worker.findOne({
        $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
        isDeleted: { $ne: true }
      }).select('+passcode');

      if (!worker) {
        return res.status(404).json({ success: false, message: 'Account not found. Please sign up first.' });
      }

      if (!worker.vendorId) {
        return res.status(403).json({ success: false, message: 'Account not linked to any vendor. Please contact your vendor.' });
      }
      if (worker.status === 'inactive' || worker.status === 'suspended') {
        return res.status(403).json({ success: false, message: 'Account suspended or inactive. Please contact your vendor.' });
      }
      if (!worker.hasPasscode || !worker.passcode) {
        return res.status(400).json({ success: false, message: 'No passcode set. Please login via OTP first.' });
      }

      const workerPasscodeMatch = await worker.comparePasscode(passcode);
      if (!workerPasscodeMatch) {
        return res.status(400).json({ success: false, message: 'Incorrect passcode. Please try again.' });
      }

      const workerLoginSessionId = Date.now().toString();
      const workerTokens = generateTokenPair({
        userId: worker._id,
        role: USER_ROLES.WORKER,
        loginSessionId: workerLoginSessionId
      });

      return res.status(200).json({
        success: true,
        isWorker: true,
        message: 'Worker login successful',
        worker: {
          id: worker._id,
          name: worker.name,
          phone: worker.phone,
          email: worker.email,
          status: worker.status,
          vendorId: worker.vendorId,
          approvalStatus: 'approved',
          isSubscriptionActive: true,
          hasPasscode: true
        },
        ...workerTokens
      });
    }

    if (vendor.approvalStatus === VENDOR_STATUS.REJECTED) {
      return res.status(200).json({
        success: true,
        message: 'Your account application has been rejected.',
        vendor: {
          adminApproval: 'rejected',
          rejectedReason: vendor.rejectedReason || 'Your application did not meet our requirements.'
        }
      });
    }

    if (vendor.approvalStatus === VENDOR_STATUS.SUSPENDED) {
      return res.status(403).json({ success: false, message: 'Account suspended. Please contact support.' });
    }

    if (!vendor.isActive) {
      return res.status(403).json({ success: false, message: 'Account deactivated. Please contact support.' });
    }

    if (!vendor.hasPasscode || !vendor.passcode) {
      return res.status(400).json({ success: false, message: 'No passcode set. Please login via OTP first.' });
    }

    const isMatch = await vendor.comparePasscode(passcode);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Incorrect passcode. Please try again.' });
    }

    // Check subscription expiry
    if (vendor.subscription && vendor.subscription.endDate && new Date(vendor.subscription.endDate) < new Date()) {
      vendor.isSubscriptionActive = false;
      await Vendor.findByIdAndUpdate(vendor._id, {
        isSubscriptionActive: false,
        'subscription.status': 'expired'
      });
    }

    const isEligibleToBeOnline = vendor.isSubscriptionActive && vendor.training?.status === 'completed';
    if (!isEligibleToBeOnline && vendor.isOnline) {
      vendor.isOnline = false;
      await Vendor.findByIdAndUpdate(vendor._id, {
        isOnline: false,
        availability: 'OFFLINE',
        availabilityStatus: 'OFFLINE'
      });
    }

    const loginSessionId = Date.now().toString();

    // Polygon GeoContext for vendor login
    let zoneStatus = { inZone: true };
    const reqLat = lat !== undefined ? parseFloat(lat) : null;
    const reqLng = lng !== undefined ? parseFloat(lng) : null;

    if (reqLat !== null && reqLng !== null && !isNaN(reqLat) && !isNaN(reqLng)) {
      const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
      const matchedZone = await findZoneByLocation(reqLat, reqLng);
      let zoneUpdate = null;
      if (matchedZone) {
        zoneUpdate = matchedZone._id;
        zoneStatus.inZone = true;
        zoneStatus.zoneName = matchedZone.name;
      } else {
        zoneStatus.inZone = false;
        const nearestZone = await findNearestZone(reqLat, reqLng);
        if (nearestZone) {
          zoneStatus.nearestZone = {
            name: nearestZone.name,
            distanceKm: nearestZone.distanceKm
          };
        }
      }
      await Vendor.findByIdAndUpdate(vendor._id, {
        loginSessionId,
        location: { lat: reqLat, lng: reqLng, updatedAt: new Date() },
        geoLocation: { type: 'Point', coordinates: [reqLng, reqLat] },
        zoneId: zoneUpdate,
        $set: { fcmTokens: [], fcmTokenMobile: [] }
      });
    } else {
      await Vendor.findByIdAndUpdate(vendor._id, {
        loginSessionId,
        $set: { fcmTokens: [], fcmTokenMobile: [] }
      });
      if (vendor.zoneId) {
        const Zone = require('../../models/Zone');
        const vendorZone = await Zone.findById(vendor.zoneId);
        if (vendorZone) {
          zoneStatus.inZone = true;
          zoneStatus.zoneName = vendorZone.name;
        }
      }
    }

    const tokens = generateTokenPair({
      userId: vendor._id,
      role: USER_ROLES.VENDOR,
      loginSessionId
    });

    const rawServices = vendor.service && vendor.service.length > 0 ? vendor.service : (vendor.categories || []);
    const Category = require('../../models/Category');
    const resolvedServices = await Promise.all(rawServices.map(async (item) => {
      if (/^[0-9a-fA-F]{24}$/.test(item)) {
        const cat = await Category.findById(item);
        return cat ? cat.title : item;
      }
      return item;
    }));

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      zoneStatus,
      vendor: {
        id: vendor._id,
        name: vendor.name,
        email: vendor.email,
        phone: vendor.phone,
        businessName: vendor.businessName,
        service: resolvedServices,
        approvalStatus: vendor.approvalStatus,
        isSubscriptionActive: vendor.isSubscriptionActive,
        subscription: vendor.subscription,
        referralCode: vendor.referralCode,
        trainingStatus: vendor.training?.status || 'not_started',
        isOnline: vendor.isOnline,
        hasPasscode: true
      },
      ...tokens
    });
  } catch (error) {
    console.error('Vendor login with passcode error:', error);
    res.status(500).json({ success: false, message: 'Passcode login failed. Please try again.' });
  }
};

/**
 * Set or Update Passcode for Vendor
 */
const setPasscode = async (req, res) => {
  try {
    const { passcode, phone, vendorId } = req.body;

    if (!passcode || String(passcode).trim().length < 4) {
      return res.status(400).json({ success: false, message: 'Passcode must be at least 4 digits' });
    }

    // This route has no auth middleware (phone-based lookup must work pre-login too), so the
    // caller's identity/role comes from a manually-decoded bearer token when present. A worker's
    // own id/phone never resolves against the Vendor collection (and vice versa) — this used to
    // look up Vendor only, so a worker setting a passcode from their own Profile always got a
    // silent 404 no matter how correct the request was.
    let targetVendor = null;
    let targetWorker = null;
    let reqId = req.userId || req.user?.id || req.user?._id;
    let reqRole = req.userRole || req.user?.role;

    if (!reqId && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      try {
        const token = req.headers.authorization.split(' ')[1];
        const decoded = verifyAccessToken(token);
        if (decoded && decoded.userId) {
          reqId = decoded.userId;
          reqRole = decoded.role;
        }
      } catch (e) {}
    }

    if (reqId) {
      if (reqRole === USER_ROLES.WORKER) {
        targetWorker = await Worker.findById(reqId);
      } else {
        targetVendor = await Vendor.findById(reqId);
        if (!targetVendor) targetWorker = await Worker.findById(reqId);
      }
    } else if (vendorId) {
      targetVendor = await Vendor.findById(vendorId);
      if (!targetVendor) targetWorker = await Worker.findById(vendorId);
    } else if (phone) {
      const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
      const phoneQuery = {
        $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
        isDeleted: { $ne: true }
      };
      targetVendor = await Vendor.findOne(phoneQuery);
      if (!targetVendor) targetWorker = await Worker.findOne(phoneQuery);
    }

    const target = targetVendor || targetWorker;
    if (!target) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPasscode = await bcrypt.hash(String(passcode).trim(), salt);
    const TargetModel = targetVendor ? Vendor : Worker;

    await TargetModel.findByIdAndUpdate(target._id, {
      $set: {
        passcode: hashedPasscode,
        hasPasscode: true
      }
    });

    res.status(200).json({
      success: true,
      message: 'Passcode set successfully',
      vendor: {
        id: target._id,
        name: target.name,
        email: target.email,
        phone: target.phone,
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
  sendRegisterOTP,
  verifyRegisterOTP,
  verifyLogin,
  register,
  login,
  logout,
  refreshToken,
  getRegistrationStatus,
  checkStatus,
  loginWithPasscode,
  setPasscode
};
