const Settings = require('../../models/Settings');
const Vendor = require('../../models/Vendor');


// Get Global Settings
// A closure that has run out is back to 0 on its own: the admin page and the booking checks both see it that way.
const withLiveSlotRules = (rules) => (rules || []).map((r) => (
  r.blockedUntil && new Date(r.blockedUntil) <= new Date() ? { ...r, days: 0, blockedUntil: null } : r
));

// What gets stored: days = 0 clears it; the same still-running closure keeps its end time (so editing the
// message does not restart the clock); a new or changed length starts now and ends days x 24 h from now.
const stampBlockedUntil = (rules, existingRules) => {
  const now = Date.now();
  return rules.map((r) => {
    if (!r.days) return { ...r, blockedUntil: null };
    const ex = (existingRules || []).find((e) => String(e.zoneId) === String(r.zoneId));
    const running = ex && ex.blockedUntil && new Date(ex.blockedUntil).getTime() > now && Number(ex.days) === r.days;
    return { ...r, blockedUntil: running ? ex.blockedUntil : new Date(now + r.days * 24 * 60 * 60 * 1000) };
  });
};

// Zone-wise COD / online payment switches (Settings > Zone-wise payments)
exports.listZonePayments = async (req, res) => {
  try {
    const Zone = require('../../models/Zone');
    const zones = await Zone.find({}).select('name isActive codEnabled onlinePaymentEnabled').sort({ name: 1 }).lean();
    res.json({ success: true, zones: zones.map((z) => ({ _id: z._id, name: z.name, isActive: z.isActive !== false, codEnabled: z.codEnabled !== false, onlinePaymentEnabled: z.onlinePaymentEnabled !== false })) });
  } catch (error) {
    console.error('[Settings] listZonePayments error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the zone payment settings' });
  }
};

exports.updateZonePayment = async (req, res) => {
  try {
    const Zone = require('../../models/Zone');
    const zone = await Zone.findById(req.params.zoneId).select('name codEnabled onlinePaymentEnabled');
    if (!zone) return res.status(404).json({ success: false, message: 'Zone not found' });
    const cod = req.body.codEnabled !== undefined ? req.body.codEnabled !== false : zone.codEnabled !== false;
    const online = req.body.onlinePaymentEnabled !== undefined ? req.body.onlinePaymentEnabled !== false : zone.onlinePaymentEnabled !== false;
    if (!cod && !online) {
      return res.status(400).json({ success: false, message: 'Keep at least one way to pay switched on for this zone.' });
    }
    zone.codEnabled = cod;
    zone.onlinePaymentEnabled = online;
    await zone.save();
    res.json({ success: true, message: `${zone.name}: ${cod ? 'COD on' : 'COD off'}, ${online ? 'online on' : 'online off'}.`, zone: { _id: zone._id, name: zone.name, codEnabled: cod, onlinePaymentEnabled: online } });
  } catch (error) {
    console.error('[Settings] updateZonePayment error:', error);
    res.status(500).json({ success: false, message: 'Could not save' });
  }
};

exports.getSettings = async (req, res, next) => {
  try {
    let settings = await Settings.findOne({ type: 'global' });

    // If no settings exist yet, create default
    if (!settings) {
      settings = await Settings.create({ type: 'global' });
    }

    // Payment / storage secrets are for the Super Admin only.
    const isSuper = ['SUPER_ADMIN', 'super_admin'].includes(req.user?.role);
    const payload = settings.toObject ? settings.toObject() : { ...settings };
    payload.zoneSlotBookingDays = withLiveSlotRules(payload.zoneSlotBookingDays);
    payload.numberMaskingProviderConfigured = require('../../services/callMaskingService').configured();
    if (!isSuper) {
      ['razorpayKeySecret', 'razorpayWebhookSecret', 'cloudinaryApiSecret', 'cloudinaryApiKey'].forEach((k) => delete payload[k]);
    }

    res.status(200).json({
      success: true,
      settings: payload
    });
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch settings'
    });
  }
};

// Update Global Settings
exports.updateSettings = async (req, res, next) => {
  try {
    const {
      visitedCharges,
      serviceGstPercentage,
      partsGstPercentage,
      vendorCgstPercentage,
      vendorSgstPercentage,
      vendorTaxRatesByType,
      servicePayoutPercentage,
      partsPayoutPercentage,
      tdsPercentage,
      tdsWithdrawalPercentage,
      tdsDeductOn,
      vendorCashLimit, // Add this
      walletCreditValue,
      cancellationPenalty,
      razorpayKeyId,
      razorpayKeySecret,
      razorpayWebhookSecret,
      cloudinaryCloudName,
      cloudinaryApiKey,
      cloudinaryApiSecret,
      storageProvider,
      reviewerKudwaZoneEnabled,
      // Billing Settings
      companyName, companyGSTIN, companyPAN, companyAddress, companyCity, companyState, companyPincode, companyPhone, companyEmail, companyCIN, companyWebsite, invoicePrefix, sacCode,
      platformSacCode, partnerInvoicePrefix, invoiceTitle, partnerInvoiceTitle, companyLogo, companySignature,
      // Support Settings
      supportEmail, supportPhone, supportWhatsapp, privacyPolicy, termsAndConditions,
      numberMaskingEnabled, numberMaskingIvrNumber, numberMaskingIvrId,
      twitterUrl, instagramUrl, youtubeUrl, linkedinUrl,
      // Booking Timing
      maxSearchTime, waveDuration, searchRadius,
      // Payment Control
      isOnlinePaymentEnabled,
      // Commission & Platform Fees
      commissionRates, platformFeeRates,
      // Police Verification
      policeVerificationDays,
      // MCQ Test
      mcqTimeLimitMinutes,
      loginReminderEnabled,
      loginReminderIntervalSeconds,
      mcqMinScoreL1,
      mcqMinScoreL2,
      commissionPercentage,
      loyaltyPointsEarningRate,
      loyaltyPointsRedemptionRate,
      loyaltyPointsCancellationPenalty,
      loyaltyPointsFixedCompletionAward,
      referralRewardReferrer,
      referralRewardReferee,
      maxWalletUsagePercentage,
      // Vendor Job Buffer / Reschedule / Reminder timing — previously vendorBusyBufferHours was
      // rendered and editable in the admin UI but never actually reached this destructure, so
      // saving it silently did nothing; fixed here alongside the two new fields.
      vendorBusyBufferHours,
      vendorStaleJobHours,
      rescheduleResponseTimeoutMinutes,
      bookingReminderMinutes,
      isInstantBookingEnabled,
      instantBookingZoneSettings,
      instantBookingMarkup,
      instantBookingWaitTime,
      showArrivalTime,
      instantBookingWindowHours,
      instantBookingVendorShare,
      paintingRates,
      propertyLayouts,
      paintingPageConfig,
      aboutPageConfig,
      shopReferralRewardShopOwner,
      shopReferralRewardVendor,
      shopReferralQrCodeUrl,
      levelConfig,
      cancellationPageConfig,
      userPlanPageConfig,
      // Booking Slot Configuration
      slotsStartTime,
      slotsEndTime,
      slotIntervalGap,
      zoneSlotBookingDays
    } = req.body;

    let validatedZoneSlotBookingDays;
    if (zoneSlotBookingDays !== undefined) {
      if (!Array.isArray(zoneSlotBookingDays)) {
        return res.status(400).json({ success: false, message: 'Zone slot settings must be a list.' });
      }

      const mongoose = require('mongoose');
      const Zone = require('../../models/Zone');
      const uniqueRules = new Map();
      for (const rule of zoneSlotBookingDays) {
        const zoneId = String(rule?.zoneId || '');
        const days = Number(rule?.days);
        if (!mongoose.Types.ObjectId.isValid(zoneId) || !Number.isInteger(days) || days < 0 || days > 90) {
          return res.status(400).json({ success: false, message: 'Each zone must have a valid blackout duration from 0 to 90 days.' });
        }
        const message = String(rule?.message ?? '').trim();
        if (message.length > 300) {
          return res.status(400).json({ success: false, message: 'The message for customers can be at most 300 characters.' });
        }
        uniqueRules.set(zoneId, { zoneId, days, message });
      }

      // A zone admin may only change the zones returned by their own zone scope. Preserve
      // settings for every other zone when a scoped admin saves this page.
      const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
      const zoneScope = await getZoneMatchFilter(req.user, '_id');
      const requestedIds = [...uniqueRules.keys()];
      const allowedZones = requestedIds.length
        ? await Zone.find({ $and: [{ _id: { $in: requestedIds } }, zoneScope] }).select('_id').lean()
        : [];
      if (allowedZones.length !== requestedIds.length) {
        return res.status(403).json({ success: false, message: 'You can only update slot settings for your assigned zones.' });
      }
      validatedZoneSlotBookingDays = [...uniqueRules.values()];
    }

    let validatedInstantBookingZoneSettings;
    if (instantBookingZoneSettings !== undefined) {
      if (!Array.isArray(instantBookingZoneSettings)) {
        return res.status(400).json({ success: false, message: 'Instant booking zone settings must be a list.' });
      }
      const mongoose = require('mongoose');
      const Zone = require('../../models/Zone');
      const uniqueOverrides = new Map();
      for (const row of instantBookingZoneSettings) {
        const zoneId = String(row?.zoneId || '');
        if (!mongoose.Types.ObjectId.isValid(zoneId) || typeof row?.isEnabled !== 'boolean') {
          return res.status(400).json({ success: false, message: 'Each instant booking zone needs a valid zone and ON/OFF value.' });
        }
        uniqueOverrides.set(zoneId, { zoneId, isEnabled: row.isEnabled });
      }
      const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');
      const zoneScope = await getZoneMatchFilter(req.user, '_id');
      const requestedIds = [...uniqueOverrides.keys()];
      const allowedZones = requestedIds.length
        ? await Zone.find({ $and: [{ _id: { $in: requestedIds } }, zoneScope] }).select('_id').lean()
        : [];
      if (allowedZones.length !== requestedIds.length) {
        return res.status(403).json({ success: false, message: 'You can only update instant booking for your assigned zones.' });
      }
      validatedInstantBookingZoneSettings = [...uniqueOverrides.values()];
    }

    if ((numberMaskingEnabled === true || numberMaskingEnabled === 'true') &&
        !require('../../services/callMaskingService').configured()) {
      return res.status(400).json({
        success: false,
        message: 'Add the BulkSMSPlans click-to-call endpoint and API credentials on the server before enabling number masking.'
      });
    }


    let settings = await Settings.findOne({ type: 'global' });

    if (!settings) {
      settings = await Settings.create({
        type: 'global',
        visitedCharges: visitedCharges !== undefined ? Number(visitedCharges) : 29,
        serviceGstPercentage: serviceGstPercentage !== undefined ? Number(serviceGstPercentage) : 18,
        partsGstPercentage: partsGstPercentage !== undefined ? Number(partsGstPercentage) : 0,
        servicePayoutPercentage: servicePayoutPercentage !== undefined ? Number(servicePayoutPercentage) : 80,
        partsPayoutPercentage: partsPayoutPercentage !== undefined ? Number(partsPayoutPercentage) : 80,
        tdsPercentage: tdsPercentage !== undefined ? Number(tdsPercentage) : 1,
        tdsWithdrawalPercentage: tdsWithdrawalPercentage !== undefined ? Math.max(0, Math.min(100, Number(tdsWithdrawalPercentage) || 0)) : 0,
        tdsDeductOn: ['withdrawal', 'both'].includes(tdsDeductOn) ? tdsDeductOn : 'booking',
        vendorCashLimit: vendorCashLimit !== undefined ? Number(vendorCashLimit) : 5000,
        walletCreditValue: walletCreditValue !== undefined ? Number(walletCreditValue) : 10,
        cancellationPenalty: cancellationPenalty !== undefined ? Number(cancellationPenalty) : 50,
        razorpayKeyId,
        razorpayKeySecret,
        razorpayWebhookSecret,
        cloudinaryCloudName,
        cloudinaryApiKey,
        cloudinaryApiSecret,
        ...(['cloudinary', 'local'].includes(storageProvider) ? { storageProvider } : {}),
        ...(typeof reviewerKudwaZoneEnabled === 'boolean' ? { reviewerKudwaZoneEnabled } : {}),
        supportEmail,
        supportPhone,
        supportWhatsapp,
        numberMaskingEnabled: numberMaskingEnabled === true || numberMaskingEnabled === 'true',
        numberMaskingIvrNumber,
        numberMaskingIvrId,
        twitterUrl,
        instagramUrl,
        youtubeUrl,
        linkedinUrl,
        privacyPolicy,
        companyName,
        companyAddress,
        companyCity,
        companyState,
        companyPincode,
        companyPhone,
        companyEmail,
        companyCIN,
        companyWebsite,
        isOnlinePaymentEnabled: isOnlinePaymentEnabled !== undefined ? isOnlinePaymentEnabled : true,
        commissionPercentage: commissionPercentage !== undefined ? Number(commissionPercentage) : 10,
        // No hardcoded fallback numbers here — when a field isn't provided, leave it undefined
        // and let the Settings schema's own default apply (the single place these defaults
        // should be declared). Previously this hardcoded 10/50 for the penalty/fixed-award
        // fields while the schema itself defaults to 0/0 — three different defaults for the
        // same two fields across schema/here/the admin config page.
        loyaltyPointsEarningRate: loyaltyPointsEarningRate !== undefined ? Number(loyaltyPointsEarningRate) : undefined,
        loyaltyPointsRedemptionRate: loyaltyPointsRedemptionRate !== undefined ? Number(loyaltyPointsRedemptionRate) : undefined,
        loyaltyPointsCancellationPenalty: loyaltyPointsCancellationPenalty !== undefined ? Number(loyaltyPointsCancellationPenalty) : undefined,
        loyaltyPointsFixedCompletionAward: loyaltyPointsFixedCompletionAward !== undefined ? Number(loyaltyPointsFixedCompletionAward) : undefined,
        referralRewardReferrer: referralRewardReferrer !== undefined ? Number(referralRewardReferrer) : 100,
        referralRewardReferee: referralRewardReferee !== undefined ? Number(referralRewardReferee) : 100,
        maxWalletUsagePercentage: maxWalletUsagePercentage !== undefined ? Number(maxWalletUsagePercentage) : 30,
        vendorBusyBufferHours: vendorBusyBufferHours !== undefined ? Number(vendorBusyBufferHours) : undefined,
        vendorStaleJobHours: vendorStaleJobHours !== undefined ? Number(vendorStaleJobHours) : undefined,
        rescheduleResponseTimeoutMinutes: rescheduleResponseTimeoutMinutes !== undefined ? Number(rescheduleResponseTimeoutMinutes) : undefined,
        bookingReminderMinutes: bookingReminderMinutes !== undefined ? Number(bookingReminderMinutes) : undefined,
        isInstantBookingEnabled: isInstantBookingEnabled !== undefined ? isInstantBookingEnabled : true,
        instantBookingZoneSettings: validatedInstantBookingZoneSettings || [],
        instantBookingMarkup: instantBookingMarkup !== undefined ? Number(instantBookingMarkup) : 99,
        instantBookingWaitTime: instantBookingWaitTime !== undefined ? Number(instantBookingWaitTime) : 45,
        showArrivalTime: showArrivalTime !== undefined ? showArrivalTime : true,
        instantBookingWindowHours: instantBookingWindowHours !== undefined ? Number(instantBookingWindowHours) : 4,
        instantBookingVendorShare: instantBookingVendorShare !== undefined ? Number(instantBookingVendorShare) : 50,
        paintingRates: paintingRates !== undefined ? paintingRates : undefined,
        propertyLayouts: propertyLayouts !== undefined ? propertyLayouts : undefined,
        paintingPageConfig: paintingPageConfig !== undefined ? paintingPageConfig : undefined,
        aboutPageConfig: aboutPageConfig !== undefined ? aboutPageConfig : undefined,
        shopReferralRewardShopOwner: shopReferralRewardShopOwner !== undefined ? Number(shopReferralRewardShopOwner) : 100,
        shopReferralRewardVendor: shopReferralRewardVendor !== undefined ? Number(shopReferralRewardVendor) : 50,
        shopReferralQrCodeUrl: shopReferralQrCodeUrl !== undefined ? shopReferralQrCodeUrl : '',
        levelConfig: levelConfig !== undefined ? levelConfig : undefined,
        cancellationPageConfig: cancellationPageConfig !== undefined ? cancellationPageConfig : undefined,
        userPlanPageConfig: userPlanPageConfig !== undefined ? userPlanPageConfig : undefined,
        vendorCgstPercentage: vendorCgstPercentage !== undefined ? Number(vendorCgstPercentage) : undefined,
        vendorSgstPercentage: vendorSgstPercentage !== undefined ? Number(vendorSgstPercentage) : undefined,
        vendorTaxRatesByType: vendorTaxRatesByType !== undefined ? vendorTaxRatesByType : undefined,
        zoneSlotBookingDays: stampBlockedUntil(validatedZoneSlotBookingDays || [], [])
      });
    } else {
      // Update fields if provided
      if (visitedCharges !== undefined) settings.visitedCharges = visitedCharges;
      if (serviceGstPercentage !== undefined) settings.serviceGstPercentage = serviceGstPercentage;
      if (partsGstPercentage !== undefined) settings.partsGstPercentage = partsGstPercentage;
      if (servicePayoutPercentage !== undefined) settings.servicePayoutPercentage = servicePayoutPercentage;
      if (partsPayoutPercentage !== undefined) settings.partsPayoutPercentage = partsPayoutPercentage;
      if (tdsPercentage !== undefined) settings.tdsPercentage = tdsPercentage;
      if (tdsWithdrawalPercentage !== undefined) settings.tdsWithdrawalPercentage = Math.max(0, Math.min(100, Number(tdsWithdrawalPercentage) || 0));
      if (tdsDeductOn !== undefined) settings.tdsDeductOn = ['withdrawal', 'both'].includes(tdsDeductOn) ? tdsDeductOn : 'booking';
      if (vendorCashLimit !== undefined) settings.vendorCashLimit = vendorCashLimit;
      if (walletCreditValue !== undefined) settings.walletCreditValue = Number(walletCreditValue);
      if (cancellationPenalty !== undefined) settings.cancellationPenalty = cancellationPenalty;
      // Was never wired into this update path — the admin "Vendor CGST/SGST" fields (and the new
      // per-registration-type rates) looked editable but never actually persisted.
      if (vendorCgstPercentage !== undefined) settings.vendorCgstPercentage = Number(vendorCgstPercentage);
      if (vendorSgstPercentage !== undefined) settings.vendorSgstPercentage = Number(vendorSgstPercentage);
      if (vendorTaxRatesByType !== undefined) {
        settings.vendorTaxRatesByType = {
          unregistered: vendorTaxRatesByType.unregistered !== undefined ? Number(vendorTaxRatesByType.unregistered) : settings.vendorTaxRatesByType?.unregistered ?? 5,
          registered: vendorTaxRatesByType.registered !== undefined ? Number(vendorTaxRatesByType.registered) : settings.vendorTaxRatesByType?.registered ?? 5,
          composite: vendorTaxRatesByType.composite !== undefined ? Number(vendorTaxRatesByType.composite) : settings.vendorTaxRatesByType?.composite ?? 5
        };
      }
      if (razorpayKeyId !== undefined) settings.razorpayKeyId = razorpayKeyId;
      if (razorpayKeySecret !== undefined) settings.razorpayKeySecret = razorpayKeySecret;
      if (razorpayWebhookSecret !== undefined) settings.razorpayWebhookSecret = razorpayWebhookSecret;
      if (cloudinaryCloudName !== undefined) settings.cloudinaryCloudName = cloudinaryCloudName;
      if (cloudinaryApiKey !== undefined) settings.cloudinaryApiKey = cloudinaryApiKey;
      if (cloudinaryApiSecret !== undefined) settings.cloudinaryApiSecret = cloudinaryApiSecret;
      if (['cloudinary', 'local'].includes(storageProvider)) settings.storageProvider = storageProvider;
      if (typeof reviewerKudwaZoneEnabled === 'boolean') settings.reviewerKudwaZoneEnabled = reviewerKudwaZoneEnabled;

      // Billing update
      if (companyName !== undefined) settings.companyName = companyName;
      if (companyGSTIN !== undefined) settings.companyGSTIN = companyGSTIN;
      if (companyPAN !== undefined) settings.companyPAN = companyPAN;
      if (companyAddress !== undefined) settings.companyAddress = companyAddress;
      if (companyCity !== undefined) settings.companyCity = companyCity;
      if (companyState !== undefined) settings.companyState = companyState;
      if (companyPincode !== undefined) settings.companyPincode = companyPincode;
      if (companyPhone !== undefined) settings.companyPhone = companyPhone;
      if (companyEmail !== undefined) settings.companyEmail = companyEmail;
      if (companyCIN !== undefined) settings.companyCIN = companyCIN;
      if (companyWebsite !== undefined) settings.companyWebsite = companyWebsite;
      if (invoicePrefix !== undefined) settings.invoicePrefix = invoicePrefix;
      if (sacCode !== undefined) settings.sacCode = sacCode;
      if (platformSacCode !== undefined) settings.platformSacCode = platformSacCode;
      if (partnerInvoicePrefix !== undefined) settings.partnerInvoicePrefix = partnerInvoicePrefix;
      if (invoiceTitle !== undefined) settings.invoiceTitle = invoiceTitle;
      if (partnerInvoiceTitle !== undefined) settings.partnerInvoiceTitle = partnerInvoiceTitle;
      if (companyLogo !== undefined) settings.companyLogo = companyLogo;
      if (companySignature !== undefined) settings.companySignature = companySignature;

      // Support update
      if (supportEmail !== undefined) settings.supportEmail = supportEmail;
      if (supportPhone !== undefined) settings.supportPhone = supportPhone;
      if (supportWhatsapp !== undefined) settings.supportWhatsapp = supportWhatsapp;
      if (numberMaskingEnabled !== undefined) {
        settings.numberMaskingEnabled = numberMaskingEnabled === true || numberMaskingEnabled === 'true';
      }
      if (numberMaskingIvrNumber !== undefined) settings.numberMaskingIvrNumber = String(numberMaskingIvrNumber || '').replace(/\D/g, '');
      if (numberMaskingIvrId !== undefined) settings.numberMaskingIvrId = String(numberMaskingIvrId || '').trim();
      if (privacyPolicy !== undefined) settings.privacyPolicy = privacyPolicy;
      if (termsAndConditions !== undefined) settings.termsAndConditions = termsAndConditions;
      if (twitterUrl !== undefined) settings.twitterUrl = twitterUrl;
      if (instagramUrl !== undefined) settings.instagramUrl = instagramUrl;
      if (youtubeUrl !== undefined) settings.youtubeUrl = youtubeUrl;
      if (linkedinUrl !== undefined) settings.linkedinUrl = linkedinUrl;

      // Booking Timing update
      if (maxSearchTime !== undefined) settings.maxSearchTime = maxSearchTime;
      if (waveDuration !== undefined) settings.waveDuration = waveDuration;
      if (searchRadius !== undefined) settings.searchRadius = searchRadius;
      if (isOnlinePaymentEnabled !== undefined) settings.isOnlinePaymentEnabled = isOnlinePaymentEnabled;

      // Commission & Platform Fees update
      if (commissionRates !== undefined) settings.commissionRates = commissionRates;
      if (platformFeeRates !== undefined) settings.platformFeeRates = platformFeeRates;

      // Police Verification update
      if (policeVerificationDays !== undefined) settings.policeVerificationDays = policeVerificationDays;

      // MCQ Test update
      if (mcqTimeLimitMinutes !== undefined) settings.mcqTimeLimitMinutes = mcqTimeLimitMinutes;
      if (loginReminderEnabled !== undefined) settings.loginReminderEnabled = Boolean(loginReminderEnabled);
      if (loginReminderIntervalSeconds !== undefined) {
        const seconds = Math.round(Number(loginReminderIntervalSeconds));
        if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
          return res.status(400).json({ success: false, message: 'Login reminder interval must be between 5 and 3600 seconds' });
        }
        settings.loginReminderIntervalSeconds = seconds;
      }
      if (mcqMinScoreL1 !== undefined) settings.mcqMinScoreL1 = mcqMinScoreL1;
      if (mcqMinScoreL2 !== undefined) settings.mcqMinScoreL2 = mcqMinScoreL2;
      if (commissionPercentage !== undefined) settings.commissionPercentage = Number(commissionPercentage);
      if (loyaltyPointsEarningRate !== undefined) settings.loyaltyPointsEarningRate = Number(loyaltyPointsEarningRate);
      if (loyaltyPointsRedemptionRate !== undefined) settings.loyaltyPointsRedemptionRate = Number(loyaltyPointsRedemptionRate);
      if (loyaltyPointsCancellationPenalty !== undefined) settings.loyaltyPointsCancellationPenalty = Number(loyaltyPointsCancellationPenalty);
      if (loyaltyPointsFixedCompletionAward !== undefined) settings.loyaltyPointsFixedCompletionAward = Number(loyaltyPointsFixedCompletionAward);
      if (referralRewardReferrer !== undefined) settings.referralRewardReferrer = Number(referralRewardReferrer);
      if (referralRewardReferee !== undefined) settings.referralRewardReferee = Number(referralRewardReferee);
      if (maxWalletUsagePercentage !== undefined) settings.maxWalletUsagePercentage = Number(maxWalletUsagePercentage);
      // Previously missing from this update path entirely — the admin UI's "Vendor Job Buffer
      // Time (Hours)" field looked editable but never actually persisted a change.
      if (vendorBusyBufferHours !== undefined) settings.vendorBusyBufferHours = Number(vendorBusyBufferHours);
      if (vendorStaleJobHours !== undefined) settings.vendorStaleJobHours = Number(vendorStaleJobHours);
      if (rescheduleResponseTimeoutMinutes !== undefined) settings.rescheduleResponseTimeoutMinutes = Number(rescheduleResponseTimeoutMinutes);
      if (bookingReminderMinutes !== undefined) settings.bookingReminderMinutes = Number(bookingReminderMinutes);
      if (isInstantBookingEnabled !== undefined) settings.isInstantBookingEnabled = isInstantBookingEnabled;
      if (validatedInstantBookingZoneSettings !== undefined) {
        const updatedZoneIds = new Set(validatedInstantBookingZoneSettings.map((row) => String(row.zoneId)));
        const untouchedOverrides = (settings.instantBookingZoneSettings || [])
          .filter((row) => !updatedZoneIds.has(String(row.zoneId)));
        settings.instantBookingZoneSettings = [...untouchedOverrides, ...validatedInstantBookingZoneSettings];
      }
      if (instantBookingMarkup !== undefined) settings.instantBookingMarkup = Number(instantBookingMarkup);
      if (instantBookingWaitTime !== undefined) settings.instantBookingWaitTime = Number(instantBookingWaitTime);
      if (showArrivalTime !== undefined) settings.showArrivalTime = showArrivalTime;
      if (instantBookingWindowHours !== undefined) settings.instantBookingWindowHours = Number(instantBookingWindowHours);
      if (instantBookingVendorShare !== undefined) settings.instantBookingVendorShare = Number(instantBookingVendorShare);
      if (paintingRates !== undefined) settings.paintingRates = paintingRates;
      if (propertyLayouts !== undefined) settings.propertyLayouts = propertyLayouts;
      if (paintingPageConfig !== undefined) settings.paintingPageConfig = paintingPageConfig;
      if (aboutPageConfig !== undefined) settings.aboutPageConfig = aboutPageConfig;
      if (shopReferralRewardShopOwner !== undefined) settings.shopReferralRewardShopOwner = Number(shopReferralRewardShopOwner);
      if (shopReferralRewardVendor !== undefined) settings.shopReferralRewardVendor = Number(shopReferralRewardVendor);
      if (shopReferralQrCodeUrl !== undefined) settings.shopReferralQrCodeUrl = shopReferralQrCodeUrl;
      if (levelConfig !== undefined) settings.levelConfig = levelConfig;
      if (cancellationPageConfig !== undefined) settings.cancellationPageConfig = cancellationPageConfig;
      if (userPlanPageConfig !== undefined) settings.userPlanPageConfig = userPlanPageConfig;

      // Booking Slot Configuration
      if (slotsStartTime !== undefined) settings.slotsStartTime = slotsStartTime;
      if (slotsEndTime !== undefined) settings.slotsEndTime = slotsEndTime;
      if (slotIntervalGap !== undefined) settings.slotIntervalGap = Number(slotIntervalGap);
      if (validatedZoneSlotBookingDays !== undefined) {
        const updatedZoneIds = new Set(validatedZoneSlotBookingDays.map((rule) => String(rule.zoneId)));
        const untouchedRules = (settings.zoneSlotBookingDays || [])
          .filter((rule) => !updatedZoneIds.has(String(rule.zoneId)));
        settings.zoneSlotBookingDays = [...untouchedRules, ...stampBlockedUntil(validatedZoneSlotBookingDays, settings.zoneSlotBookingDays)];
      }

      await settings.save();

      if (slotsStartTime !== undefined || slotsEndTime !== undefined || slotIntervalGap !== undefined) {
        try {
          const { invalidateBookingSlotCache } = require('../../services/vendorOfflineService');
          invalidateBookingSlotCache();
        } catch (_) { /* non-critical */ }
      }
    }

    // Propagate vendorCashLimit to all existing vendors if it was changed
    if (vendorCashLimit !== undefined) {
      console.log(`Updating all vendors with new cash limit: ${vendorCashLimit}`);
      await Vendor.updateMany(
        {}, // Filter: all vendors
        { $set: { 'wallet.cashLimit': vendorCashLimit } }
      );
    }

    // Propagate searchRadius to all existing vendors if it was changed
    if (searchRadius !== undefined) {
      console.log(`Updating all vendors with new service range: ${searchRadius}`);
      await Vendor.updateMany(
        {},
        { $set: { 'settings.serviceRange': searchRadius } }
      );
    }

    // Propagate updated commission rates to all existing PricingConfig records if updated.
    // The values are written with ONE bulk update (instant), so the page does not wait. The per-document save that re-runs each
    // config's own post-save sync (the old way: one slow save per config, ~1500 of them, minutes in total) now runs in the
    // background AFTER the response, so saving the commission is no longer stuck on it.
    let propagateInBackground = null;
    if (commissionRates !== undefined || commissionPercentage !== undefined) {
      try {
        const PricingConfig = require('../../models/PricingConfig');
        const globalPlat = commissionPercentage !== undefined ? Number(commissionPercentage) : settings.commissionPercentage;
        const globalL1 = (commissionRates && commissionRates.level1 !== undefined) ? Number(commissionRates.level1) : settings.commissionRates.level1;
        const globalL2 = (commissionRates && commissionRates.level2 !== undefined) ? Number(commissionRates.level2) : settings.commissionRates.level2;
        const globalL3 = (commissionRates && commissionRates.level3 !== undefined) ? Number(commissionRates.level3) : settings.commissionRates.level3;

        console.log(`Propagating commission settings to PricingConfigs: Plat=${globalPlat}%, L1=${globalL1}%, L2=${globalL2}%, L3=${globalL3}%`);
        const values = { platformCommission: globalPlat, l1Commission: globalL1, l2Commission: globalL2, l3Commission: globalL3 };
        await PricingConfig.updateMany({}, { $set: values });
        propagateInBackground = async () => {
          const ids = await PricingConfig.find({}).select('_id').lean();
          for (const { _id } of ids) {
            try {
              const prc = await PricingConfig.findById(_id);
              if (!prc) continue;
              Object.assign(prc, values);
              await prc.save(); // runs the post-save synchronization hooks
            } catch (e) { console.error('Commission sync for one pricing config failed:', e.message); }
          }
          console.log(`Commission sync finished for ${ids.length} pricing configs.`);
        };
      } catch (propError) {
        console.error('Error propagating commission rates to PricingConfig:', propError);
      }
    }

    const savedSettings = settings.toObject ? settings.toObject() : settings;
    if (savedSettings && Array.isArray(savedSettings.zoneSlotBookingDays)) {
      savedSettings.zoneSlotBookingDays = withLiveSlotRules(savedSettings.zoneSlotBookingDays);
    }
    res.status(200).json({
      success: true,
      message: 'System settings updated successfully',
      settings: savedSettings
    });
    if (propagateInBackground) setImmediate(() => { propagateInBackground().catch((e) => console.error('Commission background sync failed:', e.message)); });
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update settings'
    });
  }
};
// Get Public Settings (Visited Charges, GST)
exports.getPublicSettings = async (req, res, next) => {
  try {
    let settings = await Settings.findOne({ type: 'global' }).select('visitedCharges serviceGstPercentage partsGstPercentage supportEmail supportPhone supportWhatsapp twitterUrl instagramUrl youtubeUrl linkedinUrl privacyPolicy termsAndConditions cancellationPenalty tdsPercentage tdsWithdrawalPercentage companyName companyAddress companyCity companyState companyPincode companyPhone companyEmail companyGSTIN companyPAN companyCIN companyWebsite vendorCgstPercentage vendorSgstPercentage sacCode platformSacCode invoicePrefix partnerInvoicePrefix invoiceTitle partnerInvoiceTitle companyLogo companySignature isOnlinePaymentEnabled loginReminderEnabled loginReminderIntervalSeconds loyaltyPointsEarningRate loyaltyPointsRedemptionRate loyaltyPointsCancellationPenalty loyaltyPointsFixedCompletionAward referralRewardReferrer referralRewardReferee maxWalletUsagePercentage isInstantBookingEnabled instantBookingMarkup instantBookingWaitTime instantBookingWindowHours showArrivalTime instantBookingVendorShare commissionPercentage paintingRates propertyLayouts paintingPageConfig aboutPageConfig levelConfig cancellationPageConfig userPlanPageConfig');

    // Default if not found (fallback values)
    if (!settings) {
      settings = { visitedCharges: 29, serviceGstPercentage: 18, partsGstPercentage: 0, commissionPercentage: 20, referralRewardReferrer: 100, referralRewardReferee: 100, maxWalletUsagePercentage: 30, aboutPageConfig: { title: 'Welcome to Doormeets', subtitle: 'Your trusted partner for premium home and personal care services.', happyCustomers: '10K+', servicePartners: '500+', appRating: '4.8', mission: 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.' } };
    }

    res.status(200).json({
      success: true,
      settings
    });
  } catch (error) {
    console.error('Error fetching public settings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch settings'
    });
  }
};

// Loyalty Points Analytics (Admin Only) — computed fresh from the Transaction ledger + live
// User balances on every request, so it always reflects the latest transactions with no caching
// to go stale. Earning now creates a 'credit' Transaction (models/Booking.js post-save hook) the
// same way redeem/refund/penalty already did, so this ledger sees every loyalty event.
exports.getLoyaltyAnalytics = async (req, res) => {
  try {
    const Transaction = require('../../models/Transaction');
    const User = require('../../models/User');

    const byType = await Transaction.aggregate([
      { $match: { 'metadata.type': 'loyalty_points' } },
      {
        $group: {
          _id: '$type',
          totalPoints: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      }
    ]);

    const totals = { credit: 0, debit: 0, refund: 0, penalty: 0 };
    const counts = { credit: 0, debit: 0, refund: 0, penalty: 0 };
    byType.forEach(t => {
      if (totals[t._id] !== undefined) {
        totals[t._id] = t.totalPoints;
        counts[t._id] = t.count;
      }
    });

    const [balanceAgg] = await User.aggregate([
      { $group: { _id: null, totalOutstandingBalance: { $sum: '$loyaltyPoints' } } }
    ]);

    // Sum the actual ₹ amount snapshotted on each booking at redemption time (loyaltyDiscountAmount)
    // rather than re-deriving it from the current rate — a rate change since redemption would make
    // that wrong for historical bookings, exactly the thing this whole feature is meant to avoid.
    const Booking = require('../../models/Booking');
    const [redemptionValueAgg] = await Booking.aggregate([
      { $match: { loyaltyDiscountAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: '$loyaltyDiscountAmount' } } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalPointsIssued: totals.credit,
        totalEarnTransactions: counts.credit,
        totalPointsRedeemed: totals.debit,
        totalRedeemTransactions: counts.debit,
        totalRedemptionValueGiven: parseFloat((redemptionValueAgg?.total || 0).toFixed(2)),
        totalPointsRefunded: totals.refund,
        totalPenaltyPointsDeducted: totals.penalty,
        totalOutstandingBalance: balanceAgg?.totalOutstandingBalance || 0
      }
    });
  } catch (error) {
    console.error('Error computing loyalty analytics:', error);
    res.status(500).json({ success: false, message: 'Failed to compute loyalty analytics' });
  }
};
