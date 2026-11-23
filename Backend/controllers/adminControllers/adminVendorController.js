const Vendor = require('../../models/Vendor');
const Booking = require('../../models/Booking');
const VendorBill = require('../../models/VendorBill');
const City = require('../../models/City');
const Profession = require('../../models/Profession');
const Zone = require('../../models/Zone');
const SubscriptionPlan = require('../../models/SubscriptionPlan');
const TrainingAttempt = require('../../models/TrainingAttempt');
const { validationResult } = require('express-validator');
const { VENDOR_STATUS, BOOKING_STATUS, PAYMENT_STATUS } = require('../../utils/constants');
const { createNotification } = require('../notificationControllers/notificationController');
const { getVendorQueryFilter, getBookingQueryFilter, addScope } = require('../../utils/adminFilterHelper');
const cloudinaryService = require('../../services/cloudinaryService');

/**
 * Get all vendors with filters and pagination
 */
// Some vendors have their KYC photos stored INSIDE the vendor record as base64 text (a few MB each),
// which made the vendor list download ~15 MB. The list leaves those out (and says so with
// docsOmitted); a vendor's own details call still returns everything.
const HEAVY_DATA_URI = 20 * 1024;
const isHeavy = (v) => typeof v === 'string' && v.length > HEAVY_DATA_URI && v.startsWith('data:');
const OMITTED_DOCUMENT_PATHS = [
  'aadhar.document',
  'aadhar.backDocument',
  'pan.document',
  'otherDocuments.doc1',
  'otherDocuments.doc2',
  'otherDocuments.doc3',
  'otherDocuments.doc4',
  'gstCertificate',
  'voterId.document',
  'voterId.backDocument'
];
const HEAVY_PATHS = OMITTED_DOCUMENT_PATHS.map((path) => `-${path}`).join(' ');
const stripHeavyDocuments = (v) => {
  let omitted = false;
  const cut = (obj, key) => { if (obj && isHeavy(obj[key])) { obj[key] = null; omitted = true; } };
  ['aadhar', 'pan', 'otherDocuments', 'documents'].forEach((group) => {
    if (v[group] && typeof v[group] === 'object') { v[group] = { ...v[group] }; Object.keys(v[group]).forEach((k) => cut(v[group], k)); }
  });
  ['gstCertificate', 'profilePhoto', 'photo'].forEach((k) => cut(v, k));
  if (v.policeVerification && isHeavy(v.policeVerification.documentUrl)) { v.policeVerification = { ...v.policeVerification, documentUrl: null }; omitted = true; }
  if (omitted) v.docsOmitted = true;
  return v;
};

const getAllVendors = async (req, res) => {
  try {
    const {
      search,
      approvalStatus,
      isActive,
      categoryId,
      bookingId,
      page = 1,
      limit = 1000
    } = req.query;

    // Build query
    const query = { isDeleted: { $ne: true } };

    // CITY ADMIN FILTER
    const adminFilter = await getVendorQueryFilter(req.user);
    addScope(query, adminFilter);

    if (approvalStatus) {
      query.approvalStatus = approvalStatus;
    }
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }

    if (categoryId) {
      query.$and = [
        ...(query.$and || []),
        {
          $or: [
            { service: categoryId },
            { categories: categoryId }
          ]
        }
      ];
    }

    // When the admin is picking someone to assign to a specific booking, only vendors who can
    // actually do that booking should be listed — the same all-sub-categories rule auto-dispatch
    // uses, so the list can never offer a vendor the assign endpoint would then reject.
    if (bookingId) {
      const booking = await Booking.findById(bookingId)
        .select('requiredSubCategoryIds subCategoryId')
        .lean();

      if (booking) {
        const subCategoryIds = (booking.requiredSubCategoryIds?.length > 0)
          ? booking.requiredSubCategoryIds
          : (booking.subCategoryId ? [booking.subCategoryId] : []);

        const { buildSubCategoryCondition } = require('../../services/vendorMatchService');
        const subCategoryCondition = await buildSubCategoryCondition(subCategoryIds);
        if (subCategoryCondition) {
          query.$and = [...(query.$and || []), subCategoryCondition];
        }
      }
    }

    // Search by name, email, phone, or business name
    if (search) {
      const searchOr = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } }
      ];
      if (query.$and) {
        query.$and.push({ $or: searchOr });
      } else {
        query.$or = searchOr;
      }
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Fetch vendors, total count, and reference collections all in parallel (1 single roundtrip)
    const [vendors, total, zones, professions, plans, cityDocs] = await Promise.all([
      // The KYC photo fields are left out of the read itself (they can be MBs of base64 each);
      // docsOmitted is worked out below from whether any excluded field has a value.
      Vendor.find(query)
        .select(`-password ${HEAVY_PATHS}`)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Vendor.countDocuments(query),
      Zone.find({}).select('name').lean(),
      Profession.find({}).select('name title').lean(),
      SubscriptionPlan.find({}).select('name planName price duration badgeText').lean(),
      City.find({}).select('name').lean()
    ]);
    const cityNameMap = new Map(cityDocs.map(c => [c._id.toString(), c.name]));

    // Build O(1) in-memory lookup maps
    const zoneMap = new Map(zones.map(z => [z._id.toString(), z]));
    const profMap = new Map(professions.map(p => [p._id.toString(), p]));
    const planMap = new Map(plans.map(p => [p._id.toString(), p]));

    // Fetch latest TrainingAttempt data for vendors to populate training results
    const vendorIds = vendors.map(v => v._id);
    // The list query omits every KYC document field above, including lightweight Cloudinary URLs.
    // Mark a row whenever any omitted field has a value so the frontend knows it must fetch the
    // full vendor-details endpoint when the admin opens that vendor. Previously this only marked
    // large base64 values, leaving ordinary URL-backed documents permanently hidden in the modal.
    const omittedDocumentRows = await Vendor.aggregate([
      { $match: { _id: { $in: vendorIds } } },
      {
        $project: {
          docsOmitted: {
            $or: OMITTED_DOCUMENT_PATHS.map((path) => ({
              $gt: [
                { $strLenCP: { $convert: { input: `$${path}`, to: 'string', onError: '', onNull: '' } } },
                0
              ]
            }))
          }
        }
      }
    ]);
    const omittedDocumentSet = new Set(
      omittedDocumentRows.filter((row) => row.docsOmitted).map((row) => String(row._id))
    );
    const attempts = await TrainingAttempt.find({ vendorId: { $in: vendorIds }, completedAt: { $ne: null } })
      .select('vendorId score correctAnswers totalQuestions levelAssigned completedAt')
      .sort({ completedAt: -1 })
      .lean();

    const latestAttemptMap = {};
    attempts.forEach(att => {
      if (!att || !att.vendorId) return;
      const vid = att.vendorId.toString();
      if (!latestAttemptMap[vid]) {
        latestAttemptMap[vid] = att;
      }
    });

    const vendorsWithTraining = vendors.map(v => {
      const vObj = stripHeavyDocuments({ ...v });
      if (omittedDocumentSet.has(String(v._id))) vObj.docsOmitted = true;

      // Instant in-memory populate for zoneId
      if (vObj.zoneId) {
        vObj.zoneId = zoneMap.get(vObj.zoneId.toString()) || vObj.zoneId;
      }

      // Instant in-memory populate for zoneIds
      if (Array.isArray(vObj.zoneIds)) {
        vObj.zoneIds = vObj.zoneIds.map(zid => zoneMap.get(zid.toString()) || zid);
      }

      // what the partner chose while registering: the city and the zones they asked for (given on approval)
      if (vObj.registrationCityId) vObj.registrationCityName = cityNameMap.get(vObj.registrationCityId.toString()) || null;
      if (Array.isArray(vObj.requestedZoneIds)) {
        vObj.requestedZones = vObj.requestedZoneIds.map(zid => zoneMap.get(zid.toString())).filter(Boolean).map(z => ({ _id: z._id, name: z.name }));
      }

      // Instant in-memory populate for professions
      if (Array.isArray(vObj.professions)) {
        vObj.professions = vObj.professions.map(pid => profMap.get(pid.toString()) || pid);
      }

      // Instant in-memory populate for subscription.planId
      if (vObj.subscription && vObj.subscription.planId) {
        vObj.subscription = {
          ...vObj.subscription,
          planId: planMap.get(vObj.subscription.planId.toString()) || vObj.subscription.planId
        };
      }

      const att = latestAttemptMap[v._id.toString()];
      if (att) {
        if (!vObj.training) vObj.training = {};
        vObj.training.status = 'completed';
        vObj.training.score = att.score;
        vObj.training.correctAnswers = att.correctAnswers;
        vObj.training.totalQuestions = att.totalQuestions;
        const levelNum = att.levelAssigned === 'L1' ? 1 : att.levelAssigned === 'L2' ? 2 : 3;
        vObj.training.assignedLevel = levelNum;
      }
      return vObj;
    });

    res.status(200).json({
      success: true,
      data: vendorsWithTraining,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all vendors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendors. Please try again.'
    });
  }
};

/**
 * Get vendor details
 */
const getVendorDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const vendor = await Vendor.findById(id)
      .select('-password')
      .populate('professions', 'name title')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name')
      .populate('subscription.planId', 'name planName price duration badgeText')
      .lean();

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // the city and zones the partner asked for while registering
    if (vendor.registrationCityId) {
      const cityDoc = await City.findById(vendor.registrationCityId).select('name').lean();
      vendor.registrationCityName = cityDoc ? cityDoc.name : null;
    }
    if (Array.isArray(vendor.requestedZoneIds) && vendor.requestedZoneIds.length) {
      vendor.requestedZones = await Zone.find({ _id: { $in: vendor.requestedZoneIds } }).select('name').lean();
    }

    // Security check: Can admin access this vendor?
    const adminFilter = await getVendorQueryFilter(req.user);
    if (adminFilter._id && adminFilter._id.$in) {
      if (!adminFilter._id.$in.map(v => v.toString()).includes(vendor._id.toString())) {
        return res.status(403).json({ success: false, message: 'Access denied to this vendor.' });
      }
    }

    // Get vendor stats and latest training attempt in parallel
    const [totalBookings, completedBookings, earningsResult, latestAttempt] = await Promise.all([
      Booking.countDocuments({ vendorId: vendor._id }),
      Booking.countDocuments({ vendorId: vendor._id, status: BOOKING_STATUS.COMPLETED }),
      VendorBill.aggregate([
        {
          $match: {
            vendorId: vendor._id,
            status: 'paid'
          }
        },
        {
          $group: {
            _id: null,
            totalEarnings: { $sum: '$vendorTotalEarning' },
            totalRevenue: { $sum: '$grandTotal' }
          }
        }
      ]),
      TrainingAttempt.findOne({ vendorId: vendor._id, completedAt: { $ne: null } })
        .select('score correctAnswers totalQuestions levelAssigned completedAt')
        .sort({ completedAt: -1 })
        .lean()
    ]);

    const bookingStats = [{
      totalBookings,
      completedBookings,
      totalEarnings: earningsResult[0]?.totalEarnings || 0,
      totalRevenue: earningsResult[0]?.totalRevenue || 0
    }];

    const vendorObj = { ...vendor };
    if (latestAttempt) {
      if (!vendorObj.training) vendorObj.training = {};
      vendorObj.training.status = 'completed';
      vendorObj.training.score = latestAttempt.score;
      vendorObj.training.correctAnswers = latestAttempt.correctAnswers;
      vendorObj.training.totalQuestions = latestAttempt.totalQuestions;
      const levelNum = latestAttempt.levelAssigned === 'L1' ? 1 : latestAttempt.levelAssigned === 'L2' ? 2 : 3;
      vendorObj.training.assignedLevel = levelNum;
    }

    res.status(200).json({
      success: true,
      data: {
        vendor: vendorObj,
        stats: bookingStats[0] || {
          totalBookings: 0,
          completedBookings: 0,
          totalEarnings: 0
        }
      }
    });
  } catch (error) {
    console.error('Get vendor details error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor details. Please try again.'
    });
  }
};

/**
 * Approve vendor registration
 */
const approveVendor = async (req, res) => {
  try {
    const { id } = req.params;

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Intercept Zone Admin actions for Super Admin approval
    const { handleCityAdminApproval } = require('../../utils/approvalInterceptor');
    const intercepted = await handleCityAdminApproval(req, res, {
      requestType: 'vendor_approval',
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]),
      proposedData: {
        vendorId: vendor._id,
        vendorName: vendor.name,
        businessName: vendor.businessName,
        phone: vendor.phone,
        action: 'approve'
      },
      notes: `Zone Admin requested approval for vendor ${vendor.name} (${vendor.businessName})`
    });
    if (intercepted) return;

    if (vendor.policeVerification?.status !== 'approved') {
      return res.status(400).json({
        success: false,
        requiresPoliceVerification: true,
        message: 'Police Verification must be approved first! Please approve Police Verification on the Police Verification page before approving vendor.'
      });
    }

    const wasApproved = vendor.approvalStatus === VENDOR_STATUS.APPROVED;

    vendor.approvalStatus = VENDOR_STATUS.APPROVED;
    vendor.approvalDate = new Date();

    // The zones the partner picked while registering become theirs now. An admin who has already
    // assigned zones by hand keeps exactly what they set.
    if ((!vendor.zoneIds || vendor.zoneIds.length === 0) && Array.isArray(vendor.requestedZoneIds) && vendor.requestedZoneIds.length > 0) {
      vendor.zoneIds = vendor.requestedZoneIds;
      vendor.zoneId = vendor.requestedZoneIds[0];
    }

    // Process Shop Owner Referral Rewards if not already approved & not already processed
    if (!wasApproved && vendor.referredByShopOwner && !vendor.referralRewardProcessed) {
      try {
        const Settings = require('../../models/Settings');
        const ShopOwner = require('../../models/ShopOwner');
        const Transaction = require('../../models/Transaction');

        const existingTx = await Transaction.findOne({
          shopOwnerId: vendor.referredByShopOwner,
          type: 'shop_referral_earned',
          description: { $regex: vendor.phone }
        });

        if (!existingTx) {
          const settings = await Settings.findOne({ type: 'global' });
          const shopOwnerReward = settings?.shopReferralRewardShopOwner || 100;
          const vendorReward = settings?.shopReferralRewardVendor || 50;

          // Credit Shop Owner
          const shopOwner = await ShopOwner.findById(vendor.referredByShopOwner);
          if (shopOwner) {
            const balanceBefore = shopOwner.wallet?.balance || 0;
            shopOwner.wallet = shopOwner.wallet || { balance: 0 };
            shopOwner.wallet.balance += shopOwnerReward;
            await shopOwner.save();

            // Create transaction for shop owner
            await Transaction.create({
              shopOwnerId: shopOwner._id,
              type: 'shop_referral_earned',
              amount: shopOwnerReward,
              status: 'completed',
              paymentMethod: 'system',
              description: `Referral Reward: You referred vendor ${vendor.name} (${vendor.phone}) who has been approved!`,
              balanceBefore,
              balanceAfter: balanceBefore + shopOwnerReward
            });
          }

          // Credit Vendor
          const { rupeesToCredits, creditsToRupees } = require('../../utils/walletCreditHelper');
          const vendorBalanceBefore = await creditsToRupees(vendor.wallet?.credits || 0); // Convert credits to Rupees for transaction ledger
          vendor.wallet = vendor.wallet || { credits: 0, dues: 0 };
          vendor.wallet.credits += await rupeesToCredits(vendorReward);

          // Create transaction for vendor
          await Transaction.create({
            vendorId: vendor._id,
            type: 'earnings_credit',
            amount: vendorReward,
            status: 'completed',
            paymentMethod: 'system',
            description: `Welcome Reward: Onboarded via Shop Owner referral.`,
            balanceBefore: vendorBalanceBefore,
            balanceAfter: vendorBalanceBefore + vendorReward
          });
        }

        vendor.referralRewardProcessed = true;
      } catch (err) {
        console.error('[Shop Referral] Error distributing rewards on vendor approval:', err);
      }
    }

    await vendor.save();

    // Send notification to vendor
    await createNotification({
      vendorId: vendor._id,
      type: 'vendor_approved',
      title: 'Vendor Registration Approved',
      message: 'Your vendor registration has been approved. You can now start accepting bookings.',
      relatedId: vendor._id,
      relatedType: 'vendor'
    });

    res.status(200).json({
      success: true,
      message: 'Vendor approved successfully',
      data: vendor
    });
  } catch (error) {
    console.error('Approve vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to approve vendor. Please try again.'
    });
  }
};

/**
 * Reject vendor registration
 */
const rejectVendor = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const { reason } = req.body;

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    vendor.approvalStatus = VENDOR_STATUS.REJECTED;
    vendor.rejectedReason = reason || 'Registration rejected by admin';
    await vendor.save();

    // Send notification to vendor
    await createNotification({
      vendorId: vendor._id,
      type: 'vendor_rejected',
      title: 'Vendor Registration Rejected',
      message: `Your vendor registration has been rejected. Reason: ${vendor.rejectedReason}`,
      relatedId: vendor._id,
      relatedType: 'vendor'
    });

    res.status(200).json({
      success: true,
      message: 'Vendor rejected successfully',
      data: vendor
    });
  } catch (error) {
    console.error('Reject vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reject vendor. Please try again.'
    });
  }
};

/**
 * Suspend vendor
 */
const suspendVendor = async (req, res) => {
  try {
    const { id } = req.params;

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    vendor.approvalStatus = VENDOR_STATUS.SUSPENDED;
    vendor.isActive = false;
    await vendor.save();

    res.status(200).json({
      success: true,
      message: 'Vendor suspended successfully',
      data: vendor
    });
  } catch (error) {
    console.error('Suspend vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to suspend vendor. Please try again.'
    });
  }
};

/**
 * Issue a disciplinary strike to a vendor. There is intentionally no vendor-facing write route:
 * vendors can only read the resulting history from their profile.
 */
const addVendorStrike = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0]?.msg || 'Invalid strike reason.',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const reason = String(req.body.reason || '').trim();
    const vendor = await Vendor.findById(id);
    if (!vendor || vendor.isDeleted) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const adminFilter = await getVendorQueryFilter(req.user);
    if (adminFilter._id?.$in && !adminFilter._id.$in.some(v => String(v) === String(vendor._id))) {
      return res.status(403).json({ success: false, message: 'Access denied to this vendor.' });
    }

    vendor.strikes.push({
      reason,
      issuedAt: new Date(),
      issuedBy: req.user._id || req.user.id
    });
    await vendor.save();

    const strike = vendor.strikes[vendor.strikes.length - 1];
    createNotification({
      vendorId: vendor._id,
      type: 'vendor_strike',
      title: 'Account Strike Issued',
      message: reason
        ? `An admin issued a strike on your account. Reason: ${reason}`
        : 'An admin issued a strike on your account.',
      relatedId: vendor._id,
      relatedType: 'vendor',
      priority: 'high',
      pushData: { type: 'vendor_strike', link: '/vendor/profile' }
    }).catch(error => console.error('Vendor strike notification error:', error));

    return res.status(201).json({
      success: true,
      message: 'Strike added successfully',
      data: {
        strike,
        strikeCount: vendor.strikes.length,
        strikes: vendor.strikes
      }
    });
  } catch (error) {
    console.error('Add vendor strike error:', error);
    return res.status(500).json({ success: false, message: 'Failed to add strike. Please try again.' });
  }
};

/**
 * View vendor bookings
 */
const getVendorBookings = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, page = 1, limit = 20 } = req.query;

    // Build query
    const query = { vendorId: id };
    if (status) {
      query.status = status;
    }

    // Security Check: Can admin access this vendor?
    const vendorFilter = await getVendorQueryFilter(req.user);
    if (vendorFilter._id && vendorFilter._id.$in) {
      if (!vendorFilter._id.$in.map(v => v.toString()).includes(id)) {
        return res.status(403).json({ success: false, message: 'Access denied to this vendor.' });
      }
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get bookings
    const bookings = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('userId', 'name phone')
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
    console.error('Get vendor bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor bookings. Please try again.'
    });
  }
};

/**
 * View vendor earnings
 */
const getVendorEarnings = async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate } = req.query;

    // Get earnings from VendorBill (single source of truth)
    const billQuery = {
      vendorId: require('mongoose').Types.ObjectId(id),
      status: 'paid'
    };

    // Security Check: Can admin access this vendor?
    const vendorFilter = await getVendorQueryFilter(req.user);
    if (vendorFilter._id && vendorFilter._id.$in) {
      if (!vendorFilter._id.$in.map(v => v.toString()).includes(id)) {
        return res.status(403).json({ success: false, message: 'Access denied to this vendor.' });
      }
    }

    if (startDate || endDate) {
      billQuery.paidAt = {};
      if (startDate) billQuery.paidAt.$gte = new Date(startDate);
      if (endDate) billQuery.paidAt.$lte = new Date(endDate);
    }

    const earnings = await VendorBill.aggregate([
      { $match: billQuery },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$grandTotal' },
          vendorEarnings: { $sum: '$vendorTotalEarning' },
          platformCommission: { $sum: '$companyRevenue' },
          totalBookings: { $sum: 1 }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: earnings[0] || {
        totalRevenue: 0,
        vendorEarnings: 0,
        platformCommission: 0,
        totalBookings: 0
      }
    });
  } catch (error) {
    console.error('Get vendor earnings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor earnings. Please try again.'
    });
  }
};

/**
 * Get all vendor bookings (global)
 */
const getAllVendorBookings = async (req, res) => {
  try {
    const { status, page = 1, limit = 20, search } = req.query;

    const query = { vendorId: { $exists: true, $ne: null } };
    if (status) {
      query.status = status;
    }

    // CITY ADMIN FILTER
    const bookingFilter = await getBookingQueryFilter(req.user);
    addScope(query, bookingFilter);

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // If search is provided, we need to find vendors by business name or name first
    if (search) {
      const vendors = await Vendor.find({
        $or: [
          { businessName: { $regex: search, $options: 'i' } },
          { name: { $regex: search, $options: 'i' } },
          { phone: { $regex: search, $options: 'i' } }
        ]
      }).select('_id');

      const vendorIds = vendors.map(v => v._id);
      query.vendorId = { $in: vendorIds };
    }

    const bookings = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('vendorId', 'name businessName phone profileImage')
      .populate('userId', 'name phone')
      .populate('serviceId', 'title iconUrl')
      .populate('workerId', 'name phone')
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
    console.error('Get all vendor bookings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch all vendor bookings.'
    });
  }
};

/**
 * Get vendor payments summary
 */
const getVendorPaymentsSummary = async (req, res) => {
  try {
    // Return vendors with their wallet balances and earnings
    const query = { 'wallet.balance': { $exists: true }, isDeleted: { $ne: true } };

    // CITY ADMIN FILTER
    const adminFilter = await getVendorQueryFilter(req.user);
    addScope(query, adminFilter);

    const vendors = await Vendor.find(query)
      .select('name businessName phone wallet email approvalStatus')
      .sort({ 'wallet.balance': -1 });

    res.status(200).json({
      success: true,
      data: vendors
    });
  } catch (error) {
    console.error('Get vendor payments summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor payments summary.'
    });
  }
};

/**
 * Toggle vendor active status (approve/disable login)
 */
const toggleVendorStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    const { setVendorAccountActiveStatus } = require('../../services/vendorOfflineService');
    const updated = await setVendorAccountActiveStatus(id, Boolean(isActive));

    res.status(200).json({
      success: true,
      message: `Vendor ${isActive ? 'activated' : 'deactivated'} successfully`,
      data: updated
    });
  } catch (error) {
    console.error('Toggle vendor status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update vendor status'
    });
  }
};

/**
 * Delete vendor
 */
const deleteVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const admin = req.admin || req.user;
    const isSuperAdmin = admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin';

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    if (!isSuperAdmin) {
      // Create a deletion request for Super Admin
      const CityAdminRequest = require('../../models/CityAdminRequest');
      
      // Check if a request already exists
      const existingRequest = await CityAdminRequest.findOne({
        requestType: 'delete_vendor',
        'proposedData.vendorId': id,
        status: 'pending'
      });

      if (existingRequest) {
        return res.status(400).json({
          success: false,
          message: 'A deletion request for this vendor is already pending approval.'
        });
      }

      await CityAdminRequest.create({
        requestedBy: admin._id,
        requestedByName: admin.name,
        cityId: vendor.city || null,
        cityName: '', // We could fetch city name, but keeping it simple
        requestType: 'delete_vendor',
        proposedData: { 
          vendorId: id,
          businessName: vendor.businessName 
        },
        notes: `Requested deletion of vendor: ${vendor.businessName}`
      });

      return res.status(200).json({
        success: true,
        message: 'Vendor deletion proposal submitted for Super Admin approval.'
      });
    }

    // Super Admin deletes directly — soft delete, not a hard delete: the Deleted Accounts
    // Dashboard (admin/settings/deleted-accounts) reads Vendor.isDeleted to show the account
    // plus its booking history, and lets an admin permanently purge it later. A hard delete here
    // erased vendors with no trace and no way to review what they'd done before removal.
    vendor.isDeleted = true;
    vendor.deletedAt = new Date();
    vendor.isActive = false;
    await vendor.save();

    res.status(200).json({
      success: true,
      message: 'Vendor deleted successfully'
    });
  } catch (error) {
    console.error('Delete vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete vendor'
    });
  }
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Bring a vendor's sub-category list back in line with the categories they actually hold.
 *
 * Two things go wrong without this, both of which decide whether a vendor receives work:
 *
 *  - Dropping a category used to leave its sub-categories behind. Harmless while sub-categories
 *    were only a narrowing filter, but they are now an ALL-of requirement
 *    (vendorMatchService.buildSubCategoryCondition), so the leftovers are dead weight that can
 *    never match anything and make the admin screen lie about what the vendor covers.
 *
 *  - Adding a category granted nothing under it, so the vendor held a category they could not
 *    receive a single booking for. A category with no sub-categories ticked is therefore read as
 *    "all of them" — the same default vendor signup applies — since the alternative is a category
 *    that silently does nothing. An admin narrowing a vendor ticks the specific ones instead.
 *
 * Categories may be stored as ObjectIds or as titles (see the Vendor model), so both are resolved.
 */
const reconcileVendorSubCategories = async (vendor) => {
  const SubCategory = require('../../models/SubCategory');
  const Category = require('../../models/Category');

  const assignedCategories = [...new Set(
    [...(vendor.service || []), ...(vendor.categories || [])].map(String).filter(Boolean)
  )];

  if (assignedCategories.length === 0) {
    vendor.subCategories = [];
    return;
  }

  const ids = assignedCategories.filter((v) => /^[0-9a-fA-F]{24}$/.test(v));
  const titles = assignedCategories.filter((v) => !/^[0-9a-fA-F]{24}$/.test(v));

  const categoryOr = [];
  if (ids.length > 0) categoryOr.push({ _id: { $in: ids } });
  if (titles.length > 0) {
    categoryOr.push({ title: { $in: titles.map((t) => new RegExp(`^${escapeRegex(t.trim())}$`, 'i')) } });
  }
  if (categoryOr.length === 0) return;

  const categoryDocs = await Category.find({ $or: categoryOr }).select('_id').lean();
  if (categoryDocs.length === 0) return;

  const subs = await SubCategory.find({ categoryId: { $in: categoryDocs.map((c) => c._id) } })
    .select('_id categoryId title')
    .lean();

  const ticked = new Set((vendor.subCategories || []).map((s) => String(s).toLowerCase()));
  const isTicked = (sub) =>
    ticked.has(sub._id.toString().toLowerCase()) || ticked.has(String(sub.title).toLowerCase());

  const byCategory = new Map();
  subs.forEach((s) => {
    const key = s.categoryId.toString();
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(s);
  });

  const resolved = [];
  byCategory.forEach((list) => {
    const picked = list.filter(isTicked);
    (picked.length > 0 ? picked : list).forEach((s) => resolved.push(s._id.toString()));
  });

  vendor.subCategories = resolved;
};

/**
 * Update vendor (categories, status, and level)
 */
const updateVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      isActive, service, subCategories, brands, currentLevel, vendorType, zoneId, zoneIds, zoneLocations, gstin, lat, lng, locationAddress,
      // Basic profile — locked on the vendor's own screen once approved
      // (vendorProfileController.updateProfile's profileLockedForVendor), so this is the only
      // place any of it can be corrected from then on.
      name, phone, businessName, email, profilePhoto,
      paymentQrCode,
      // KYC documents — vendor-submitted once, locked from further vendor edits after approval
      // (vendorProfileController.updateProfile), so this admin endpoint is the only place they
      // can be corrected from here on. Unrestricted for admin regardless of approval status.
      aadharName, aadharNumber, aadharDocument, aadharBackDocument,
      panNumber, panDocument,
      otherDocument1, otherDocument2, otherDocument3, otherDocument4,
      gstCertificate
    } = req.body;

    const vendor = await Vendor.findById(id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) {
        return res.status(400).json({ success: false, message: 'Name cannot be empty' });
      }
      vendor.name = trimmedName;
    }

    if (phone !== undefined) {
      const cleanPhone = String(phone).replace(/\D/g, '');
      if (cleanPhone.length < 10 || cleanPhone.length > 13) {
        return res.status(400).json({ success: false, message: 'Please provide a valid phone number' });
      }
      if (cleanPhone !== vendor.phone) {
        const duplicate = await Vendor.findOne({ phone: cleanPhone, isDeleted: { $ne: true }, _id: { $ne: id } });
        if (duplicate) {
          return res.status(400).json({ success: false, message: 'Another vendor is already registered with this phone number' });
        }
        vendor.phone = cleanPhone;
        // A changed number hasn't been OTP-verified — vendor's next login re-verifies it.
        vendor.isPhoneVerified = false;
      }
    }

    if (businessName !== undefined) {
      vendor.businessName = businessName ? String(businessName).trim() : null;
    }

    if (email !== undefined) {
      vendor.email = email ? String(email).trim() : null;
    }

    if (profilePhoto !== undefined && profilePhoto) {
      if (profilePhoto.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(profilePhoto, { folder: 'vendors/profiles' });
        vendor.profilePhoto = uploadRes.success ? uploadRes.url : profilePhoto;
      } else {
        vendor.profilePhoto = profilePhoto;
      }
    }

    if (paymentQrCode !== undefined) {
      if (!paymentQrCode) {
        vendor.paymentQrCode = null;
      } else if (String(paymentQrCode).startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(paymentQrCode, { folder: 'vendors/payment-qrs' });
        if (!uploadRes.success) return res.status(400).json({ success: false, message: 'Could not upload vendor payment QR' });
        vendor.paymentQrCode = uploadRes.url;
      } else {
        vendor.paymentQrCode = String(paymentQrCode);
      }
    }

    if (zoneLocations !== undefined) {
      const zLocArr = Array.isArray(zoneLocations) ? zoneLocations : [];
      vendor.zoneLocations = zLocArr
        .filter(zl => zl && (zl.zoneId || zl.zone) && Number.isFinite(parseFloat(zl.lat)) && Number.isFinite(parseFloat(zl.lng)))
        .map(zl => ({
          zoneId: zl.zoneId || zl.zone,
          lat: parseFloat(zl.lat),
          lng: parseFloat(zl.lng),
          address: zl.address || ''
        }));
    }

    // Admin-set business location (map pin). Deliberately does NOT touch zoneId/zoneIds —
    // this is the same mistake the vendor's own address screen used to make: setting a pin
    // silently reassigning which zone's bookings the vendor receives. Zone assignment here is
    // controlled only by the explicit zoneIds checkboxes above; this pin is display/sort data
    // (map marker accuracy, "within X km" text, tie-break order within a wave) — see
    // vendorMatchService.zoneMatchCondition for the actual dispatch rule.
    if (lat !== undefined && lng !== undefined && lat !== null && lng !== null) {
      const parsedLat = parseFloat(lat);
      const parsedLng = parseFloat(lng);
      if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && Math.abs(parsedLat) <= 90 && Math.abs(parsedLng) <= 180) {
        vendor.address = {
          ...(vendor.address ? vendor.address.toObject?.() ?? vendor.address : {}),
          ...(locationAddress ? { fullAddress: locationAddress } : {}),
          lat: parsedLat,
          lng: parsedLng
        };
        vendor.geoLocation = { type: 'Point', coordinates: [parsedLng, parsedLat] };
      }
    } else if (Array.isArray(vendor.zoneLocations) && vendor.zoneLocations.length > 0 && (!vendor.address?.lat || !vendor.address?.lng)) {
      const firstZLoc = vendor.zoneLocations[0];
      vendor.address = {
        ...(vendor.address ? vendor.address.toObject?.() ?? vendor.address : {}),
        ...(firstZLoc.address ? { fullAddress: firstZLoc.address } : {}),
        lat: firstZLoc.lat,
        lng: firstZLoc.lng
      };
      vendor.geoLocation = { type: 'Point', coordinates: [firstZLoc.lng, firstZLoc.lat] };
    }

    if (isActive !== undefined) {
      vendor.isActive = Boolean(isActive);
      if (!vendor.isActive) {
        vendor.isOnline = false;
        vendor.availability = 'OFFLINE';
        vendor.availabilityStatus = 'OFFLINE';
        vendor.lastSeenAt = new Date();
      }
    }

    // Printed as "Business GSTIN" on the partner tax invoice; admin can correct what the vendor
    // entered. Empty clears it, so an unregistered partner leaves the field blank on the invoice.
    if (gstin !== undefined) {
      vendor.gstin = gstin ? String(gstin).trim().toUpperCase() : null;
    }

    // Admin override of the vendor's own registration-status choice — drives which of
    // Settings.vendorTaxRatesByType applies to this vendor's payouts from here on
    // (commissionService.getVendorTaxPercents). Does not touch past/already-settled bookings.
    if (vendorType !== undefined && ['unregistered', 'registered', 'composite'].includes(vendorType)) {
      vendor.vendorType = vendorType;
    }

    if (zoneIds !== undefined) {
      const zArr = Array.isArray(zoneIds) ? zoneIds : (zoneIds ? [zoneIds] : []);
      vendor.zoneIds = zArr;
      vendor.zoneId = zArr.length > 0 ? zArr[0] : null;
    } else if (zoneId !== undefined) {
      vendor.zoneId = zoneId || null;
      vendor.zoneIds = zoneId ? [zoneId] : [];
    }
    
    if (service !== undefined) {
      vendor.service = Array.isArray(service) ? service : [service];
      // `categories` is a legacy duplicate of `service` that vendor matching still reads
      // (`$or: [{categories}, {service}]`). Only `service` was being written here, so removing a
      // category from this screen left it behind on `categories` and the vendor kept receiving
      // that category's bookings — the removal appeared to save and did nothing.
      vendor.categories = vendor.service;
    }

    if (subCategories !== undefined) {
      vendor.subCategories = Array.isArray(subCategories) ? subCategories : [subCategories];
    }

    if (service !== undefined || subCategories !== undefined) {
      await reconcileVendorSubCategories(vendor);
    }

    if (brands !== undefined) {
      vendor.brands = Array.isArray(brands) ? brands : [brands];
    }

    if (currentLevel !== undefined) {
      vendor.currentLevel = currentLevel;
      if (currentLevel === 'L1') {
        vendor.level = 1;
      } else if (currentLevel === 'L2') {
        vendor.level = 2;
      } else {
        vendor.level = 3;
      }
    }

    // KYC documents — admin can always correct these, including after approval (unlike the
    // vendor's own profile endpoint, which locks them once approved). Values arrive either as a
    // Cloudinary URL already, or a fresh base64 upload that needs pushing to Cloudinary first.
    const uploadIfBase64 = async (value) => {
      if (!value || !value.startsWith('data:')) return value;
      const uploadRes = await cloudinaryService.uploadFile(value, { folder: 'vendors/documents' });
      return uploadRes.success ? uploadRes.url : value;
    };

    // Parallelize all base64 document uploads to prevent sequential blocking (7s delay -> <1.5s)
    const [
      uploadedAadharFront,
      uploadedAadharBack,
      uploadedPan,
      uploadedGst,
      uploadedOther1,
      uploadedOther2,
      uploadedOther3,
      uploadedOther4
    ] = await Promise.all([
      (aadharDocument && aadharDocument.startsWith('data:')) ? uploadIfBase64(aadharDocument) : Promise.resolve(aadharDocument),
      (aadharBackDocument && aadharBackDocument.startsWith('data:')) ? uploadIfBase64(aadharBackDocument) : Promise.resolve(aadharBackDocument),
      (panDocument && panDocument.startsWith('data:')) ? uploadIfBase64(panDocument) : Promise.resolve(panDocument),
      (gstCertificate && gstCertificate.startsWith('data:')) ? uploadIfBase64(gstCertificate) : Promise.resolve(gstCertificate),
      (otherDocument1 && otherDocument1.startsWith('data:')) ? uploadIfBase64(otherDocument1) : Promise.resolve(otherDocument1),
      (otherDocument2 && otherDocument2.startsWith('data:')) ? uploadIfBase64(otherDocument2) : Promise.resolve(otherDocument2),
      (otherDocument3 && otherDocument3.startsWith('data:')) ? uploadIfBase64(otherDocument3) : Promise.resolve(otherDocument3),
      (otherDocument4 && otherDocument4.startsWith('data:')) ? uploadIfBase64(otherDocument4) : Promise.resolve(otherDocument4)
    ]);

    if (aadharName !== undefined || aadharNumber !== undefined || uploadedAadharFront !== undefined || uploadedAadharBack !== undefined) {
      vendor.aadhar = vendor.aadhar || {};
      if (aadharName !== undefined) vendor.aadhar.name = aadharName ? String(aadharName).replace(/[^a-zA-Z\s]/g, '').trim() : '';
      if (aadharNumber !== undefined) vendor.aadhar.number = aadharNumber || '';
      if (uploadedAadharFront) vendor.aadhar.document = uploadedAadharFront;
      if (uploadedAadharBack) vendor.aadhar.backDocument = uploadedAadharBack;
      vendor.markModified('aadhar');
    }

    if (panNumber !== undefined || uploadedPan !== undefined) {
      vendor.pan = vendor.pan || {};
      if (panNumber !== undefined) vendor.pan.number = panNumber || '';
      if (uploadedPan) vendor.pan.document = uploadedPan;
      vendor.markModified('pan');
    }

    if (uploadedGst) {
      vendor.gstCertificate = uploadedGst;
    }

    const otherDocsInput = { doc1: uploadedOther1, doc2: uploadedOther2, doc3: uploadedOther3, doc4: uploadedOther4 };
    for (const [slot, value] of Object.entries(otherDocsInput)) {
      if (value === undefined || !value) continue;
      vendor.otherDocuments = vendor.otherDocuments && !Array.isArray(vendor.otherDocuments) ? vendor.otherDocuments : {};
      vendor.otherDocuments[slot] = value;
      vendor.markModified('otherDocuments');
    }

    // Ensure otherDocuments in DB is an object not an array to avoid Mongo error "Cannot create field 'doc1' in element {otherDocuments: []}"
    if (Array.isArray(vendor.otherDocuments)) {
      const arr = vendor.otherDocuments;
      vendor.otherDocuments = {
        doc1: arr[0] || null,
        doc2: arr[1] || null,
        doc3: arr[2] || null,
        doc4: arr[3] || null
      };
      vendor.markModified('otherDocuments');
    }

    try {
      await vendor.save();
    } catch (saveErr) {
      if (saveErr?.message?.includes('otherDocuments')) {
        // Fix BSON type mismatch in collection directly and retry
        await Vendor.collection.updateOne(
          { _id: vendor._id },
          { $set: { otherDocuments: { doc1: null, doc2: null, doc3: null, doc4: null } } }
        );
        await vendor.save();
      } else {
        throw saveErr;
      }
    }

    // Perform post-save active/offline background sync if isActive was updated
    if (isActive !== undefined) {
      try {
        const { ensureVendorOnlineIfAllowed } = require('../../services/vendorOfflineService');
        if (vendor.isActive && ensureVendorOnlineIfAllowed) {
          await ensureVendorOnlineIfAllowed(id);
        }
      } catch (syncErr) {
        console.warn('Non-blocking vendor offline sync warning:', syncErr?.message || syncErr);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Vendor updated successfully',
      data: vendor
    });
  } catch (error) {
    console.error('Update vendor error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to update vendor'
    });
  }
};

/**
 * Get vendor incentive statistics (rating and bookings count) in date range
 */
const getVendorIncentiveStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'Start Date and End Date are required'
      });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    const Review = require('../../models/Review');
    const { getWalletCreditValue } = require('../../utils/walletCreditHelper');

    const [vendors, creditRate] = await Promise.all([
      Vendor.find({ approvalStatus: VENDOR_STATUS.APPROVED, isActive: true })
        .select('name businessName phone wallet.credits wallet.dues wallet.earnings wallet.incentives')
        .lean(),
      getWalletCreditValue()
    ]);

    const stats = await Promise.all(vendors.map(async (vendor) => {
      // Completed Booking count in date range
      const bookingsCount = await Booking.countDocuments({
        vendorId: vendor._id,
        status: 'completed',
        createdAt: { $gte: start, $lte: end }
      });

      // Average Rating in date range
      const reviewResult = await Review.aggregate([
        {
          $match: {
            vendorId: vendor._id,
            createdAt: { $gte: start, $lte: end },
            status: 'active'
          }
        },
        {
          $group: {
            _id: null,
            avgRating: { $avg: '$rating' }
          }
        }
      ]);

      const averageRating = reviewResult[0]?.avgRating ? parseFloat(reviewResult[0].avgRating.toFixed(2)) : 0;

      return {
        id: vendor._id,
        name: vendor.name,
        businessName: vendor.businessName,
        phone: vendor.phone,
        incentives: Number(vendor.wallet?.incentives) || 0,
        earnings: vendor.wallet?.earnings || 0, // real job income only
        credits: vendor.wallet?.credits || 0,
        availableBalance: (vendor.wallet?.credits || 0) * creditRate, // full wallet balance
        dues: vendor.wallet?.dues || 0,
        bookingsCount,
        averageRating
      };
    }));

    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('Get vendor incentive stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor incentive stats'
    });
  }
};

/**
 * Get incentive transaction history
 */
const getIncentiveHistory = async (req, res) => {
  try {
    const Transaction = require('../../models/Transaction');
    
    // Find credit transactions containing "Incentive" or marked as admin adjustment
    const transactions = await Transaction.find({
      type: 'credit',
      vendorId: { $ne: null },
      $or: [
        { referenceType: 'admin_adjustment' },
        { referenceType: { $exists: false } },
        { referenceType: null },
        { description: /incentive/i }
      ]
    })
      .populate('vendorId', 'name businessName phone')
      .sort({ createdAt: -1 });

    const formattedHistory = transactions.map(tx => ({
      id: tx._id,
      amount: tx.amount,
      description: tx.description,
      createdAt: tx.createdAt,
      vendor: tx.vendorId ? {
        id: tx.vendorId._id,
        name: tx.vendorId.name,
        businessName: tx.vendorId.businessName,
        phone: tx.vendorId.phone
      } : null
    }));

    res.status(200).json({
      success: true,
      data: formattedHistory
    });
  } catch (error) {
    console.error('Get incentive history error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch incentive history'
    });
  }
};

/**
 * Award incentive to vendor
 */
const giveVendorIncentive = async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, notes } = req.body;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Valid amount is required'
      });
    }

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Credit the incentive to the vendor's incentives pool and their spendable credits pool,
    // so it immediately functions as usable balance for accepting bookings.
    const { rupeesToCredits, creditsToRupees } = require('../../utils/walletCreditHelper');
    const creditsToAdd = await rupeesToCredits(parsedAmount);

    const updatedVendor = await Vendor.findByIdAndUpdate(
      id,
      {
        $inc: {
          'wallet.incentives': parsedAmount,
          'wallet.credits': creditsToAdd
        }
      },
      { new: true }
    );

    // Create completed credit transaction for rupees ledger
    const Transaction = require('../../models/Transaction');
    await Transaction.create({
      vendorId: vendor._id,
      type: 'credit',
      amount: parsedAmount,
      description: notes || `Admin Incentive of ₹${parsedAmount} awarded`,
      status: 'completed',
      referenceType: 'admin_adjustment'
    });

    // Create CreditTransaction for vendor's credits history
    try {
      const CreditTransaction = require('../../models/CreditTransaction');
      await CreditTransaction.create({
        vendorId: vendor._id,
        type: 'recharge',
        amount: creditsToAdd,
        description: notes || `Admin Incentive of ₹${parsedAmount} awarded (${creditsToAdd.toFixed(2)} Credits)`,
        status: 'completed'
      });
    } catch (creditErr) {
      console.error('Error logging CreditTransaction for incentive:', creditErr.message);
    }

    // Notify vendor
    try {
      await createNotification({
        vendorId: vendor._id,
        type: 'wallet_credit',
        title: '🎉 Incentive Received!',
        message: `Admin has credited ₹${parsedAmount} incentive to your wallet.`,
        data: {
          amount: parsedAmount,
          notes: notes || ''
        },
        pushData: {
          type: 'wallet_update',
          link: '/vendor/wallet'
        }
      });
    } catch (notifErr) {
      console.error('FCM/Notification error during incentive:', notifErr.message);
    }

    const totalCombinedEarnings = (Number(updatedVendor.wallet?.earnings) || 0) + (Number(updatedVendor.wallet?.incentives) || 0);

    res.status(200).json({
      success: true,
      message: `Incentive of ₹${parsedAmount} successfully credited to ${vendor.businessName || vendor.name}`,
      data: {
        earnings: updatedVendor.wallet?.earnings || 0,
        incentives: updatedVendor.wallet?.incentives || 0,
        totalEarnings: totalCombinedEarnings,
        credits: updatedVendor.wallet?.credits || 0,
        availableBalance: await creditsToRupees(updatedVendor.wallet?.credits || 0),
        dues: updatedVendor.wallet?.dues || 0
      }
    });
  } catch (error) {
    console.error('Give vendor incentive error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to award incentive'
    });
  }
};

/**
 * Get all vendors with wallet info for admin wallet management
 */
const getVendorWallets = async (req, res) => {
  try {
    const { search, page = 1, limit = 20, frozenOnly } = req.query;
    const query = { isDeleted: { $ne: true } };

    const adminFilter = await getVendorQueryFilter(req.user);
    addScope(query, adminFilter);

    if (frozenOnly === 'true') {
      query['wallet.isBlocked'] = true;
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Global stats filter scoped to admin's zone permissions (across all vendors, not just current page)
    const statsQuery = { isDeleted: { $ne: true } };
    addScope(statsQuery, adminFilter);

    const { getWalletCreditValue } = require('../../utils/walletCreditHelper');
    const [vendors, total, statsAgg, creditRate] = await Promise.all([
      Vendor.find(query)
        .select('name businessName phone profilePhoto approvalStatus isActive wallet createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Vendor.countDocuments(query),
      Vendor.aggregate([
        { $match: statsQuery },
        {
          $group: {
            _id: null,
            totalVendors: { $sum: 1 },
            frozenWallets: {
              $sum: { $cond: [{ $eq: ['$wallet.isBlocked', true] }, 1, 0] }
            },
            totalEarnings: { $sum: { $ifNull: ['$wallet.earnings', 0] } },
            totalIncentives: { $sum: { $ifNull: ['$wallet.incentives', 0] } },
            totalDues: { $sum: { $ifNull: ['$wallet.dues', 0] } },
            totalCashCollected: { $sum: { $ifNull: ['$wallet.totalCashCollected', 0] } },
            totalWithdrawn: { $sum: { $ifNull: ['$wallet.totalWithdrawn', 0] } }
          }
        }
      ]),
      getWalletCreditValue()
    ]);

    const statsData = (statsAgg && statsAgg[0]) || {
      totalVendors: total,
      frozenWallets: 0,
      totalEarnings: 0,
      totalIncentives: 0,
      totalDues: 0,
      totalCashCollected: 0,
      totalWithdrawn: 0
    };

    const combinedTotalEarnings = (Number(statsData.totalEarnings) || 0) + (Number(statsData.totalIncentives) || 0);

    const enrichedVendors = vendors.map(v => {
      const credits = Number(v.wallet?.credits) || 0;
      const earnings = Number(v.wallet?.earnings) || 0;
      const incentives = Number(v.wallet?.incentives) || 0;
      return {
        ...v,
        creditRate,
        availableBalance: credits * creditRate,
        totalEarnings: earnings + incentives
      };
    });

    res.status(200).json({
      success: true,
      data: enrichedVendors,
      creditRate,
      stats: {
        totalVendors: statsData.totalVendors,
        frozenWallets: statsData.frozenWallets,
        totalEarnings: statsData.totalEarnings,
        totalIncentives: statsData.totalIncentives,
        combinedTotalEarnings,
        totalDues: statsData.totalDues,
        totalCashCollected: statsData.totalCashCollected,
        totalWithdrawn: statsData.totalWithdrawn
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor wallets error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch vendor wallets.' });
  }
};

/**
 * Freeze or unfreeze a vendor's wallet
 */
const toggleVendorWalletFreeze = async (req, res) => {
  try {
    const { id } = req.params;
    const { freeze, reason } = req.body;

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    vendor.wallet.isBlocked = !!freeze;
    vendor.wallet.blockedAt = freeze ? new Date() : null;
    vendor.wallet.blockReason = freeze ? (reason || 'Frozen by admin') : null;
    await vendor.save();

    // Notify vendor. type must match Notification.js's enum exactly — 'wallet_frozen'/
    // 'wallet_unfrozen' aren't valid values there (the schema already has 'account_frozen'/
    // 'account_unfrozen' for this exact case), so this create() was throwing a validation error
    // on every single freeze/unfreeze — caught internally by createNotification (which never lets
    // an error escape to the caller), so the freeze itself always succeeded silently while the
    // vendor never actually got notified.
    await createNotification({
      vendorId: vendor._id,
      type: freeze ? 'account_frozen' : 'account_unfrozen',
      title: freeze ? 'Wallet Frozen' : 'Wallet Unfrozen',
      message: freeze
        ? `Your wallet has been frozen by admin. Reason: ${reason || 'Policy violation'}. Contact support for help.`
        : 'Your wallet has been unfrozen. You can now withdraw your earnings.',
      relatedId: vendor._id,
      relatedType: 'vendor'
    });

    res.status(200).json({
      success: true,
      message: freeze ? 'Vendor wallet frozen successfully' : 'Vendor wallet unfrozen successfully',
      data: {
        vendorId: id,
        walletIsBlocked: vendor.wallet.isBlocked,
        blockedAt: vendor.wallet.blockedAt,
        blockReason: vendor.wallet.blockReason
      }
    });
  } catch (error) {
    console.error('Toggle vendor wallet freeze error:', error);
    res.status(500).json({ success: false, message: 'Failed to update wallet status.' });
  }
};

/**
 * Adjust a vendor's wallet (credit/debit earnings/incentives, or dues)
 * Admin action: kam karna (debit) ya jyada karna (credit)
 */
const adjustVendorWallet = async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, type = 'credit', target = 'balance', reason } = req.body;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'A valid positive amount is required.'
      });
    }

    if (!['credit', 'debit'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Type must be either "credit" (increase) or "debit" (decrease).'
      });
    }

    if (!['balance', 'dues'].includes(target)) {
      return res.status(400).json({
        success: false,
        message: 'Target must be either "balance" or "dues".'
      });
    }

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found.'
      });
    }

    // Initialize wallet object if missing
    if (!vendor.wallet) {
      vendor.wallet = {
        credits: 0,
        dues: 0,
        earnings: 0,
        incentives: 0,
        totalCashCollected: 0,
        totalWithdrawn: 0,
        totalSettled: 0,
        isBlocked: false
      };
    }

    const { rupeesToCredits, getWalletCreditValue } = require('../../utils/walletCreditHelper');
    const Transaction = require('../../models/Transaction');
    const CreditTransaction = require('../../models/CreditTransaction');

    const curEarnings = Number(vendor.wallet.earnings) || 0;
    const curIncentives = Number(vendor.wallet.incentives) || 0;
    const curTotalEarnings = curEarnings + curIncentives;
    const curDues = Number(vendor.wallet.dues) || 0;
    const curCredits = Number(vendor.wallet.credits) || 0;

    let balanceBefore = curTotalEarnings;
    let balanceAfter = curTotalEarnings;

    if (target === 'balance') {
      if (type === 'credit') {
        // Admin increases vendor's wallet balance / incentive
        const creditsToAdd = await rupeesToCredits(parsedAmount);

        vendor.wallet.incentives = Math.round((curIncentives + parsedAmount) * 100) / 100;
        vendor.wallet.credits = Math.round((curCredits + creditsToAdd) * 100) / 100;

        balanceAfter = Math.round((curTotalEarnings + parsedAmount) * 100) / 100;

        await Transaction.create({
          vendorId: vendor._id,
          zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
          type: 'credit',
          amount: parsedAmount,
          status: 'completed',
          paymentMethod: 'system',
          referenceType: 'admin_adjustment',
          balanceBefore,
          balanceAfter,
          description: reason ? `Admin Credit: ${reason}` : `Admin credited ₹${parsedAmount} to wallet balance`
        });

        try {
          await CreditTransaction.create({
            vendorId: vendor._id,
            type: 'admin_adjustment',
            amount: creditsToAdd,
            description: reason ? `Admin Credit: ${reason} (+${creditsToAdd.toFixed(2)} Credits)` : `Admin added ₹${parsedAmount} (+${creditsToAdd.toFixed(2)} Credits)`,
            status: 'completed'
          });
        } catch (creditErr) {
          console.error('CreditTransaction error on admin credit:', creditErr.message);
        }

        // Notify vendor
        try {
          await createNotification({
            vendorId: vendor._id,
            type: 'wallet_topup',
            title: '💰 Wallet Credited!',
            message: `Admin has added ₹${parsedAmount} to your wallet balance.${reason ? ` Reason: ${reason}` : ''}`,
            data: { amount: parsedAmount, reason },
            pushData: { type: 'wallet_update', link: '/vendor/wallet' }
          });
        } catch (nErr) {
          console.error('Notification error on admin credit:', nErr.message);
        }

      } else {
        // type === 'debit' (Kam karna / deduct)
        const creditRate = await getWalletCreditValue();
        const availableBalance = curCredits * creditRate;
        const maxDeductible = Math.max(curTotalEarnings, availableBalance);
        if (parsedAmount > maxDeductible) {
          return res.status(400).json({
            success: false,
            message: `Cannot deduct ₹${parsedAmount}. Vendor only has ₹${maxDeductible.toFixed(2)} available.`
          });
        }

        // Deduct from incentives first, remainder from earnings
        const deductFromIncentives = Math.min(curIncentives, parsedAmount);
        const deductFromEarnings = Math.round((parsedAmount - deductFromIncentives) * 100) / 100;

        vendor.wallet.incentives = Math.max(0, Math.round((curIncentives - deductFromIncentives) * 100) / 100);
        vendor.wallet.earnings = Math.max(0, Math.round((curEarnings - deductFromEarnings) * 100) / 100);

        const creditsToDeduct = await rupeesToCredits(parsedAmount);
        vendor.wallet.credits = Math.max(0, Math.round((curCredits - creditsToDeduct) * 100) / 100);

        balanceAfter = Math.round((curTotalEarnings - parsedAmount) * 100) / 100;

        await Transaction.create({
          vendorId: vendor._id,
          zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
          type: 'debit',
          amount: parsedAmount,
          status: 'completed',
          paymentMethod: 'system',
          referenceType: 'admin_adjustment',
          balanceBefore,
          balanceAfter,
          description: reason ? `Admin Debit: ${reason}` : `Admin deducted ₹${parsedAmount} from wallet balance`
        });

        try {
          await CreditTransaction.create({
            vendorId: vendor._id,
            type: 'admin_adjustment',
            amount: -creditsToDeduct,
            description: reason ? `Admin Debit: ${reason} (-${creditsToDeduct.toFixed(2)} Credits)` : `Admin deducted ₹${parsedAmount} (-${creditsToDeduct.toFixed(2)} Credits)`,
            status: 'completed'
          });
        } catch (creditErr) {
          console.error('CreditTransaction error on admin debit:', creditErr.message);
        }

        // Notify vendor
        try {
          await createNotification({
            vendorId: vendor._id,
            type: 'general',
            title: '⚠️ Wallet Deducted',
            message: `Admin has deducted ₹${parsedAmount} from your wallet balance.${reason ? ` Reason: ${reason}` : ''}`,
            data: { amount: parsedAmount, reason },
            pushData: { type: 'wallet_update', link: '/vendor/wallet' }
          });
        } catch (nErr) {
          console.error('Notification error on admin debit:', nErr.message);
        }
      }
    } else if (target === 'dues') {
      // Adjusting COD dues
      balanceBefore = curDues;
      if (type === 'debit') {
        // Admin reduces/clears dues owed by vendor
        const duesReduction = Math.min(curDues, parsedAmount);
        vendor.wallet.dues = Math.max(0, Math.round((curDues - duesReduction) * 100) / 100);
        vendor.wallet.totalSettled = (vendor.wallet.totalSettled || 0) + duesReduction;
        balanceAfter = vendor.wallet.dues;

        // Auto-unblock if dues drop below cash limit
        if (vendor.wallet.isBlocked && vendor.wallet.dues <= (vendor.wallet.cashLimit || 10000)) {
          vendor.wallet.isBlocked = false;
          vendor.wallet.blockedAt = null;
          vendor.wallet.blockReason = null;
        }

        const Settlement = require('../../models/Settlement');
        const cleanRef = `ADJUST-CLEAR-${Date.now()}`;
        const settlement = await Settlement.create({
          vendorId: vendor._id,
          zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
          amount: duesReduction,
          balanceBefore,
          balanceAfter,
          status: 'approved',
          paymentMethod: 'other',
          paymentReference: cleanRef,
          adminNotes: reason ? `Admin Dues Adjustment: ${reason}` : `Admin cleared/reduced dues by ₹${duesReduction}`,
          processedBy: req.user._id || req.user.id,
          processedAt: new Date()
        });

        await Transaction.create({
          vendorId: vendor._id,
          zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
          type: 'settlement',
          amount: duesReduction,
          status: 'completed',
          paymentMethod: 'system',
          referenceType: 'admin_adjustment',
          referenceId: cleanRef,
          balanceBefore,
          balanceAfter,
          description: reason ? `Admin Dues Reduction: ${reason}` : `Admin reduced COD dues by ₹${duesReduction}`,
          metadata: {
            settlementId: settlement._id,
            processedBy: req.user._id || req.user.id
          }
        });

        try {
          const { recordSettlement } = require('../../services/earningTrackerService');
          recordSettlement(new Date(), duesReduction);
        } catch (trackerErr) {
          console.error('Record settlement in tracker error:', trackerErr.message);
        }

        try {
          await createNotification({
            vendorId: vendor._id,
            type: 'general',
            title: '✅ COD Dues Reduced',
            message: `Admin has reduced your COD dues by ₹${duesReduction}.${reason ? ` Reason: ${reason}` : ''}`,
            data: { amount: duesReduction, reason },
            pushData: { type: 'wallet_update', link: '/vendor/wallet' }
          });
        } catch (nErr) {
          console.error('Notification error on admin dues reduction:', nErr.message);
        }
      } else {
        // type === 'credit': Admin increases dues owed by vendor
        vendor.wallet.dues = Math.round((curDues + parsedAmount) * 100) / 100;
        balanceAfter = vendor.wallet.dues;

        await Transaction.create({
          vendorId: vendor._id,
          zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]) || null,
          type: 'debit',
          amount: parsedAmount,
          status: 'completed',
          paymentMethod: 'system',
          referenceType: 'admin_adjustment',
          balanceBefore,
          balanceAfter,
          description: reason ? `Admin Dues Added: ${reason}` : `Admin added ₹${parsedAmount} to COD dues`
        });

        try {
          await createNotification({
            vendorId: vendor._id,
            type: 'general',
            title: '⚠️ COD Dues Added',
            message: `Admin has added ₹${parsedAmount} to your COD dues.${reason ? ` Reason: ${reason}` : ''}`,
            data: { amount: parsedAmount, reason },
            pushData: { type: 'wallet_update', link: '/vendor/wallet' }
          });
        } catch (nErr) {
          console.error('Notification error on admin dues addition:', nErr.message);
        }
      }
    }

    await vendor.save();

    const finalTotalEarnings = (Number(vendor.wallet.earnings) || 0) + (Number(vendor.wallet.incentives) || 0);

    return res.status(200).json({
      success: true,
      message: `Vendor wallet ${target} successfully ${type === 'credit' ? (target === 'dues' ? 'increased' : 'credited') : (target === 'dues' ? 'reduced' : 'debited')} by ₹${parsedAmount}.`,
      data: {
        vendorId: vendor._id,
        earnings: vendor.wallet.earnings,
        incentives: vendor.wallet.incentives,
        totalEarnings: finalTotalEarnings,
        credits: vendor.wallet.credits,
        dues: vendor.wallet.dues,
        target,
        type,
        amount: parsedAmount
      }
    });
  } catch (error) {
    console.error('Adjust vendor wallet error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to adjust vendor wallet: ' + error.message
    });
  }
};

/**
 * GET /api/admin/vendors/leaderboard
 * Top vendors ranked by rating and by completed jobs — overall, or scoped to one zone.
 * Uses the same denormalized Vendor.rating/completedJobs counters the All Vendors table and
 * incentive-stats endpoint already trust, so no separate Booking aggregation is needed.
 */
const getVendorLeaderboard = async (req, res) => {
  try {
    const { zoneId, sortBy = 'rating', limit = 20 } = req.query;
    const cappedLimit = Math.min(parseInt(limit) || 20, 100);

    const query = {
      isDeleted: { $ne: true },
      approvalStatus: 'approved'
    };

    // CITY ADMIN FILTER — a scoped admin only ever ranks their own vendors
    const adminFilter = await getVendorQueryFilter(req.user);
    addScope(query, adminFilter);

    if (zoneId && zoneId !== 'all') {
      query.$or = [{ zoneIds: zoneId }, { zoneId }];
    }

    const sortField = sortBy === 'completedJobs' ? 'completedJobs' : 'rating';
    // Tiebreaker is always the other metric — a 5.0-rated vendor with 2 jobs shouldn't outrank a
    // 4.9-rated vendor with 200 jobs on a wafer-thin rating difference alone.
    const secondaryField = sortField === 'rating' ? 'completedJobs' : 'rating';

    const vendors = await Vendor.find(query)
      .select('name businessName photo profilePhoto rating totalReviews completedJobs zoneId zoneIds')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name')
      .sort({ [sortField]: -1, [secondaryField]: -1 })
      .limit(cappedLimit)
      .lean();

    const data = vendors.map((v, idx) => ({
      rank: idx + 1,
      vendorId: v._id,
      name: v.name,
      businessName: v.businessName,
      photo: v.profilePhoto || v.photo || null,
      rating: v.rating || 0,
      totalReviews: v.totalReviews || 0,
      completedJobs: v.completedJobs || 0,
      zones: (v.zoneIds?.length > 0 ? v.zoneIds : (v.zoneId ? [v.zoneId] : [])).map(z => ({ id: z._id, name: z.name }))
    }));

    res.status(200).json({
      success: true,
      sortBy: sortField,
      zoneId: zoneId || 'all',
      data
    });
  } catch (error) {
    console.error('Get vendor leaderboard error:', error);
    res.status(500).json({ success: false, message: 'Failed to load vendor leaderboard' });
  }
};

/**
 * Create a new vendor directly by Admin
 */
const createVendor = async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      businessName,
      categories,
      zoneId,
      zoneIds,
      isApproved = true,
      vendorType = 'unregistered',
      gstin
    } = req.body;

    if (!name || !phone) {
      return res.status(400).json({
        success: false,
        message: 'Name and phone number are required.'
      });
    }

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid 10-digit phone number.'
      });
    }

    // Check if phone number already exists
    const existing = await Vendor.findOne({
      $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      isDeleted: { $ne: true }
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'A vendor with this phone number already exists.'
      });
    }

    // Admin created vendors start in PENDING status, requiring training & subscription completion
    const approvalStatus = VENDOR_STATUS.PENDING;

    // Handle zone assignment
    const assignedZoneIds = Array.isArray(zoneIds) && zoneIds.length > 0
      ? zoneIds
      : (zoneId ? [zoneId] : []);

    const vendor = await Vendor.create({
      name: name.trim(),
      phone: cleanPhone,
      email: email ? email.trim().toLowerCase() : undefined,
      businessName: businessName ? businessName.trim() : name.trim(),
      categories: Array.isArray(categories) ? categories : [],
      service: Array.isArray(categories) ? categories : [],
      zoneId: zoneId || (assignedZoneIds[0] || undefined),
      zoneIds: assignedZoneIds,
      approvalStatus,
      vendorType: vendorType || 'unregistered',
      gstin: gstin ? gstin.trim().toUpperCase() : undefined,
      isActive: true,
      isPhoneVerified: true,
      training: {
        status: 'not_started'
      },
      policeVerification: {
        status: 'pending'
      }
      // wallet intentionally omitted — the schema's own defaults (credits/earnings/dues: 0)
      // apply, same as self-registered vendors (vendorAuthController.js#register). This used to
      // hardcode wallet.credits: 100 with no matching CreditTransaction ledger entry, so an
      // admin-created vendor's Available Balance briefly showed 100 Credits out of nowhere.
    });

    res.status(201).json({
      success: true,
      message: 'Vendor created successfully',
      vendor
    });
  } catch (error) {
    console.error('Create vendor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create vendor: ' + error.message
    });
  }
};

/**
 * Assign / Grant Subscription to Vendor directly by Admin
 * POST /api/admin/vendors/:id/subscription/assign
 */
const assignVendorSubscription = async (req, res) => {
  try {
    const { id } = req.params;
    const { planId, customDays, startDate, endDate, notes, amount = 0 } = req.body;

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    let plan = null;
    let planName = 'Custom Admin Plan';
    let durationDays = parseInt(customDays) || 30;

    if (planId) {
      plan = await SubscriptionPlan.findById(planId);
      if (plan) {
        planName = plan.name || plan.planName || 'Standard Plan';
        if (!customDays) {
          durationDays = parseInt(plan.duration) || 30;
        }
      }
    }

    const calculatedStartDate = startDate ? new Date(startDate) : new Date();
    let calculatedEndDate;
    if (endDate) {
      calculatedEndDate = new Date(endDate);
    } else {
      calculatedEndDate = new Date(calculatedStartDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
    }

    vendor.subscription = {
      planId: plan ? plan._id : null,
      startDate: calculatedStartDate,
      endDate: calculatedEndDate,
      status: 'active'
    };
    vendor.isSubscriptionActive = true;

    // If vendor was waiting in pending/signup approval, approve them
    if (vendor.approvalStatus !== 'approved') {
      vendor.approvalStatus = 'approved';
      vendor.adminApproval = 'approved';
    }

    await vendor.save();

    // Record Subscription Transaction for audit/history
    const SubscriptionTransaction = require('../../models/SubscriptionTransaction');
    await SubscriptionTransaction.create({
      vendorId: vendor._id,
      planId: plan ? plan._id : null,
      amount: parseFloat(amount) || 0,
      paymentMethod: 'admin_grant',
      notes: notes || 'Assigned by Admin',
      razorpay_order_id: `admin_assigned_${Date.now()}`,
      razorpay_payment_id: `admin_grant_${req.user?._id || 'admin'}`,
      startDate: calculatedStartDate,
      endDate: calculatedEndDate,
      status: 'captured'
    }).catch(err => console.error('[adminVendorController] SubscriptionTransaction error:', err));

    // Send real-time notification to vendor
    createNotification({
      vendorId: vendor._id,
      type: 'subscription_activated',
      title: 'Subscription Activated by Admin',
      message: `Admin has assigned you the ${planName} subscription valid until ${calculatedEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.${notes ? ' Note: ' + notes : ''}`,
      relatedId: vendor._id,
      relatedType: 'vendor'
    }).catch(err => console.error('Notification error:', err));

    // Populate plan info for response
    const populatedVendor = await Vendor.findById(id)
      .select('-password')
      .populate('subscription.planId', 'name planName price duration badgeText')
      .lean();

    res.status(200).json({
      success: true,
      message: `Subscription successfully assigned to ${vendor.name}!`,
      data: populatedVendor.subscription
    });
  } catch (error) {
    console.error('Assign subscription error:', error);
    res.status(500).json({ success: false, message: 'Failed to assign subscription: ' + error.message });
  }
};

/**
 * Extend Vendor's Subscription
 * POST /api/admin/vendors/:id/subscription/extend
 */
const extendVendorSubscription = async (req, res) => {
  try {
    const { id } = req.params;
    const { extensionDays, newEndDate, notes } = req.body;

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const now = new Date();
    const currentEndDate = vendor.subscription?.endDate ? new Date(vendor.subscription.endDate) : null;
    let finalEndDate;

    if (newEndDate) {
      finalEndDate = new Date(newEndDate);
    } else if (extensionDays) {
      const daysToAdd = parseInt(extensionDays) || 0;
      if (daysToAdd <= 0) {
        return res.status(400).json({ success: false, message: 'Please provide valid extension days (> 0)' });
      }

      // If current subscription is still active and not expired, extend from current end date
      if (currentEndDate && currentEndDate > now && vendor.subscription?.status === 'active') {
        finalEndDate = new Date(currentEndDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
      } else {
        // If expired or no end date, extend from now
        finalEndDate = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
      }
    } else {
      return res.status(400).json({ success: false, message: 'Please specify extension days or a new end date' });
    }

    const startDate = vendor.subscription?.startDate || now;
    vendor.subscription = {
      planId: vendor.subscription?.planId || null,
      startDate,
      endDate: finalEndDate,
      status: 'active'
    };
    vendor.isSubscriptionActive = true;

    await vendor.save();

    // Record Subscription Transaction for audit/history
    const SubscriptionTransaction = require('../../models/SubscriptionTransaction');
    await SubscriptionTransaction.create({
      vendorId: vendor._id,
      planId: vendor.subscription?.planId || null,
      amount: 0,
      paymentMethod: 'admin_extension',
      notes: notes || `Extended by ${extensionDays || 'custom'} days`,
      razorpay_order_id: `admin_extended_${Date.now()}`,
      razorpay_payment_id: `admin_extension_${extensionDays || 'custom'}d`,
      startDate: now,
      endDate: finalEndDate,
      status: 'captured'
    }).catch(err => console.error('[adminVendorController] SubscriptionTransaction extend error:', err));

    // Send real-time notification to vendor
    createNotification({
      vendorId: vendor._id,
      type: 'subscription_extended',
      title: 'Subscription Extended by Admin',
      message: `Your subscription has been extended until ${finalEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.${notes ? ' Note: ' + notes : ''}`,
      relatedId: vendor._id,
      relatedType: 'vendor'
    }).catch(err => console.error('Notification error:', err));

    // Populate plan info for response
    const populatedVendor = await Vendor.findById(id)
      .select('-password')
      .populate('subscription.planId', 'name planName price duration badgeText')
      .lean();

    res.status(200).json({
      success: true,
      message: `Subscription successfully extended until ${finalEndDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}!`,
      data: populatedVendor.subscription
    });
  } catch (error) {
    console.error('Extend subscription error:', error);
    res.status(500).json({ success: false, message: 'Failed to extend subscription: ' + error.message });
  }
};

module.exports = {
  getAllVendors,
  getVendorDetails,
  createVendor,
  approveVendor,
  rejectVendor,
  suspendVendor,
  addVendorStrike,
  getVendorBookings,
  getVendorEarnings,
  getAllVendorBookings,
  getVendorPaymentsSummary,
  toggleVendorStatus,
  deleteVendor,
  updateVendor,
  getVendorIncentiveStats,
  giveVendorIncentive,
  getIncentiveHistory,
  getVendorWallets,
  toggleVendorWalletFreeze,
  adjustVendorWallet,
  getVendorLeaderboard,
  assignVendorSubscription,
  extendVendorSubscription
};


