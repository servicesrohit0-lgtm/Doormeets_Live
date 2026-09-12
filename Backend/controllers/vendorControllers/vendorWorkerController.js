const Worker = require('../../models/Worker');
const Vendor = require('../../models/Vendor');
const Booking = require('../../models/Booking');
const { validationResult } = require('express-validator');
const cloudinaryService = require('../../services/cloudinaryService');
const { WORKER_STATUS, BOOKING_STATUS } = require('../../utils/constants');

/**
 * Get vendor's workers
 */
const getVendorWorkers = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { status, page = 1, limit = 20 } = req.query;

    // Build query
    const query = { vendorId, isDeleted: { $ne: true } };
    if (status) {
      query.status = status;
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get workers
    const workers = await Worker.find(query)
      .select('-password')
      .populate('serviceCategories', 'title')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count
    const total = await Worker.countDocuments(query);

    res.status(200).json({
      success: true,
      data: workers,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get vendor workers error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch workers. Please try again.'
    });
  }
};

/**
 * GET /api/vendors/workers/zones
 * The vendor's own admin-assigned zone(s), for the Add Worker form's zone picker — a
 * single-zone vendor just gets shown their one zone, a multi-zone vendor picks from these.
 */
const getMyZones = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const vendor = await Vendor.findById(vendorId).select('zoneId zoneIds').populate('zoneIds', 'name').populate('zoneId', 'name').lean();
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }
    const zones = (Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0)
      ? vendor.zoneIds.filter(Boolean).map(z => ({ id: z._id, name: z.name }))
      : (vendor.zoneId ? [{ id: vendor.zoneId._id, name: vendor.zoneId.name }] : []);

    res.status(200).json({ success: true, zones });
  } catch (error) {
    console.error('Get vendor zones error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch zones' });
  }
};

/**
 * Add worker
 */
const addWorker = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const {
      name,
      email,
      phone,
      aadhar,
      serviceCategories,
      address,
      zoneId: requestedZoneId,
      zoneIds: requestedZoneIds
    } = req.body;

    // Resolve which of the vendor's OWN assigned zones this worker goes into (single or multiple).
    const resolveWorkerZones = (owningVendor) => {
      const vendorAssignedZones = (Array.isArray(owningVendor?.zoneIds) && owningVendor.zoneIds.length > 0)
        ? owningVendor.zoneIds.map(z => String(z._id || z))
        : (owningVendor?.zoneId ? [String(owningVendor.zoneId._id || owningVendor.zoneId)] : []);

      let resolvedZoneIds = [];
      if (Array.isArray(requestedZoneIds) && requestedZoneIds.length > 0) {
        resolvedZoneIds = requestedZoneIds.filter(zid => vendorAssignedZones.includes(String(zid)));
      }
      if (resolvedZoneIds.length === 0 && requestedZoneId && vendorAssignedZones.includes(String(requestedZoneId))) {
        resolvedZoneIds = [requestedZoneId];
      }
      if (resolvedZoneIds.length === 0) {
        resolvedZoneIds = vendorAssignedZones.slice(0, 1);
      }
      const primaryZoneId = (requestedZoneId && resolvedZoneIds.includes(String(requestedZoneId)))
        ? requestedZoneId
        : (resolvedZoneIds[0] || null);

      return { primaryZoneId, resolvedZoneIds };
    };

    // Upload Aadhar document to Cloudinary if it's a base64 string
    let aadharUrl = aadhar && aadhar.document ? aadhar.document : null;
    if (aadharUrl && aadharUrl.startsWith('data:')) {
      const uploadRes = await cloudinaryService.uploadFile(aadharUrl, { folder: 'workers/documents' });
      if (uploadRes.success) aadharUrl = uploadRes.url;
    }

    // Resolve category titles (the form sends titles, not ids) or raw ids to actual ObjectIds —
    // shared by both the relink and create paths below, since serviceCategories is never already
    // in the shape the schema expects (an array of ObjectId).
    const resolveServiceCategoryIds = async (categories) => {
      if (!categories || categories.length === 0) return [];
      const Category = require('../../models/Category');
      const validObjectIds = categories.filter(id => /^[0-9a-fA-F]{24}$/.test(id));
      const foundCategories = await Category.find({
        $or: [
          { title: { $in: categories } },
          { _id: { $in: validObjectIds } }
        ]
      });
      return foundCategories.map(c => c._id);
    };

    // Phone numbers must be unique across Vendor and Worker together — login (verifyLogin/
    // sendOTP) resolves a phone to exactly one account, and a Vendor match there always takes
    // priority unless it's a permanently-abandoned pending signup. Catching the collision here,
    // at creation time, is what actually prevents a worker from ending up unable to log in.
    const existingVendorWithPhone = await Vendor.findOne({ phone, isDeleted: { $ne: true } }).select('_id');
    if (existingVendorWithPhone) {
      return res.status(400).json({
        success: false,
        message: 'This phone number is already registered as a vendor account. Use a different number for this worker.'
      });
    }

    // Check if worker already exists
    let worker = await Worker.findOne({ phone });

    if (worker) {
      // If worker exists but has no vendor, link them and update details
      if (!worker.vendorId) {
        const owningVendorForRelink = await Vendor.findById(vendorId).select('zoneId zoneIds').lean();
        const resolved = resolveWorkerZones(owningVendorForRelink);
        worker.vendorId = vendorId;
        worker.zoneId = resolved.primaryZoneId;
        worker.zoneIds = resolved.resolvedZoneIds;
        worker.name = name;
        worker.email = email;
        if (aadhar) {
          worker.aadhar = {
            number: aadhar.number,
            document: aadharUrl
          };
        }
        // Was assigning the raw title/id strings straight onto an ObjectId-array field —
        // Mongoose's cast on save threw a 500 for every relink that included categories.
        if (serviceCategories) worker.serviceCategories = await resolveServiceCategoryIds(serviceCategories);
        if (address) worker.address = address;
        worker.status = WORKER_STATUS.ACTIVE;

        await worker.save();

        return res.status(200).json({
          success: true,
          message: 'Existing worker successfully linked to your account',
          data: worker
        });
      }

      return res.status(400).json({
        success: false,
        message: 'Worker with this phone number is already registered with a vendor'
      });
    }

    const serviceCategoryIds = await resolveServiceCategoryIds(serviceCategories);

    // Inherit the owning vendor's zone(s) (or the ones explicitly picked, for a multi-zone vendor)
    const owningVendor = await Vendor.findById(vendorId).select('zoneId zoneIds').lean();
    const resolvedZones = resolveWorkerZones(owningVendor);

    // Create worker
    worker = await Worker.create({
      name,
      email: email || null, // Handle empty string as null for sparse index
      phone,
      aadhar: {
        number: aadhar.number,
        document: aadharUrl
      },
      vendorId,
      zoneId: resolvedZones.primaryZoneId,
      zoneIds: resolvedZones.resolvedZoneIds,
      serviceCategories: serviceCategoryIds,
      address: address || {},
      status: WORKER_STATUS.ACTIVE,
      approvalStatus: 'pending',
      isActive: true
    });

    res.status(201).json({
      success: true,
      message: 'Worker added successfully',
      data: worker
    });
  } catch (error) {
    console.error('Add worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add worker. Please try again.'
    });
  }
};

/**
 * Link existing worker by phone
 */
const linkWorker = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { phone } = req.body;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required'
      });
    }

    const worker = await Worker.findOne({ phone });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found with this phone number'
      });
    }

    if (worker.vendorId) {
      return res.status(400).json({
        success: false,
        message: 'Worker is already linked to another vendor'
      });
    }

    // Link worker
    worker.vendorId = vendorId;
    worker.status = WORKER_STATUS.ACTIVE;
    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker linked successfully',
      data: worker
    });

  } catch (error) {
    console.error('Link worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to link worker'
    });
  }
};

/**
 * Update worker details
 */
const updateWorker = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { id } = req.params;
    const updateData = req.body;

    // Verify worker belongs to vendor
    const worker = await Worker.findOne({ _id: id, vendorId });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found or does not belong to your vendor account'
      });
    }

    // Update fields
    if (updateData.name) worker.name = updateData.name;
    if (updateData.email !== undefined) worker.email = updateData.email || null;
    if (updateData.phone && updateData.phone !== worker.phone) {
      const existingWorker = await Worker.findOne({ phone: updateData.phone });
      if (existingWorker) {
        return res.status(400).json({
          success: false,
          message: 'Another worker is already registered with this phone number'
        });
      }
      worker.phone = updateData.phone;
    }
    if (updateData.serviceCategories) {
      const Category = require('../../models/Category');
      const validObjectIds = updateData.serviceCategories.filter(id => /^[0-9a-fA-F]{24}$/.test(id));
      const foundCategories = await Category.find({
        $or: [
          { title: { $in: updateData.serviceCategories } },
          { _id: { $in: validObjectIds } }
        ]
      });
      worker.serviceCategories = foundCategories.map(c => c._id);
    }
    if (updateData.address) worker.address = { ...worker.address, ...updateData.address };
    if (updateData.status) worker.status = updateData.status;

    // Update Zone(s) if provided
    if (updateData.zoneIds !== undefined || updateData.zoneId !== undefined) {
      const owningVendor = await Vendor.findById(vendorId).select('zoneId zoneIds').lean();
      const vendorAssignedZones = (Array.isArray(owningVendor?.zoneIds) && owningVendor.zoneIds.length > 0)
        ? owningVendor.zoneIds.map(z => String(z._id || z))
        : (owningVendor?.zoneId ? [String(owningVendor.zoneId._id || owningVendor.zoneId)] : []);

      if (Array.isArray(updateData.zoneIds)) {
        const filtered = updateData.zoneIds.filter(zid => vendorAssignedZones.includes(String(zid)));
        worker.zoneIds = filtered;
        worker.zoneId = (updateData.zoneId && filtered.includes(String(updateData.zoneId)))
          ? updateData.zoneId
          : (filtered[0] || null);
      } else if (updateData.zoneId && vendorAssignedZones.includes(String(updateData.zoneId))) {
        worker.zoneId = updateData.zoneId;
        worker.zoneIds = [updateData.zoneId];
      }
    }

    // Update Aadhar if provided
    if (updateData.aadhar) {
      let aadharUrl = updateData.aadhar.document || worker.aadhar?.document;
      if (aadharUrl && aadharUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(aadharUrl, { folder: 'workers/documents' });
        if (uploadRes.success) aadharUrl = uploadRes.url;
      }
      worker.aadhar = {
        number: updateData.aadhar.number || worker.aadhar?.number,
        document: aadharUrl
      };
    }

    // Update Profile Photo if provided
    if (updateData.profilePhoto !== undefined) {
      let photoUrl = updateData.profilePhoto;
      if (photoUrl && photoUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(photoUrl, { folder: 'workers/profiles' });
        if (uploadRes.success) photoUrl = uploadRes.url;
      }
      worker.profilePhoto = photoUrl;
    }

    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker updated successfully',
      data: worker
    });
  } catch (error) {
    console.error('Update worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update worker. Please try again.'
    });
  }
};

/**
 * Remove worker
 */
const removeWorker = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    // Verify worker belongs to vendor
    const worker = await Worker.findOne({ _id: id, vendorId });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found or does not belong to your vendor account'
      });
    }

    // Check if worker has active bookings
    const activeBookings = await Booking.countDocuments({
      workerId: id,
      status: { $in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.IN_PROGRESS] }
    });

    if (activeBookings > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot remove worker with ${activeBookings} active booking(s)`
      });
    }

    // Remove worker (soft delete)
    worker.status = WORKER_STATUS.INACTIVE;
    worker.isDeleted = true;
    worker.deletedAt = new Date();
    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker removed successfully'
    });
  } catch (error) {
    console.error('Remove worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove worker. Please try again.'
    });
  }
};

/**
 * Get worker performance stats
 */
const getWorkerPerformance = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    // Verify worker belongs to vendor
    const worker = await Worker.findOne({ _id: id, vendorId });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found or does not belong to your vendor account'
      });
    }

    // Get booking stats
    const stats = await Booking.aggregate([
      {
        $match: { workerId: id }
      },
      {
        $group: {
          _id: null,
          totalJobs: { $sum: 1 },
          completedJobs: {
            $sum: {
              $cond: [{ $eq: ['$status', BOOKING_STATUS.COMPLETED] }, 1, 0]
            }
          },
          totalRevenue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', BOOKING_STATUS.COMPLETED] },
                    { $eq: ['$paymentStatus', 'success'] }
                  ]
                },
                '$finalAmount',
                0
              ]
            }
          },
          averageRating: { $avg: '$rating' }
        }
      }
    ]);

    const performance = stats[0] || {
      totalJobs: 0,
      completedJobs: 0,
      totalRevenue: 0,
      averageRating: 0
    };

    res.status(200).json({
      success: true,
      data: {
        worker: {
          id: worker._id,
          name: worker.name,
          phone: worker.phone,
          rating: worker.rating || 0
        },
        performance: {
          ...performance,
          completionRate: performance.totalJobs
            ? ((performance.completedJobs / performance.totalJobs) * 100).toFixed(2)
            : 0,
          averageRating: performance.averageRating
            ? performance.averageRating.toFixed(2)
            : 0
        }
      }
    });
  } catch (error) {
    console.error('Get worker performance error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker performance. Please try again.'
    });
  }
};

/**
 * Get single worker by ID
 */
const getVendorWorkerById = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;

    const worker = await Worker.findOne({ _id: id, vendorId })
      .populate('serviceCategories', 'title')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name');

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found or does not belong to your vendor account'
      });
    }

    res.status(200).json({
      success: true,
      data: worker
    });
  } catch (error) {
    console.error('Get worker by ID error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker details'
    });
  }
};

/**
 * GET /api/vendors/workers/withdrawals
 * Payout requests from THIS vendor's own workers only — a worker's withdrawal request now
 * routes here first (see workerWalletController.requestWithdrawal) instead of only to admin.
 */
const getWorkerWithdrawals = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { status } = req.query;

    const myWorkerIds = await Worker.find({ vendorId }).select('_id');
    const workerIds = myWorkerIds.map(w => w._id);

    const query = { workerId: { $in: workerIds }, userType: 'worker' };
    if (status) query.status = status;

    const Withdrawal = require('../../models/Withdrawal');
    const withdrawals = await Withdrawal.find(query)
      .populate('workerId', 'name phone wallet')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, data: withdrawals });
  } catch (error) {
    console.error('Get worker withdrawals error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch withdrawal requests' });
  }
};

/**
 * POST /api/vendors/workers/withdrawals/:id/approve
 * Same deduction/ledger logic as the admin-side approveWithdrawal (settlementController.js) for
 * a worker withdrawal — no TDS/platform-fee cut, the worker gets the full requested amount —
 * just scoped so a vendor can only ever act on their own workers' requests.
 */
const approveWorkerWithdrawal = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { transactionReference, notes } = req.body;

    const Withdrawal = require('../../models/Withdrawal');
    const withdrawal = await Withdrawal.findById(id);
    if (!withdrawal || withdrawal.userType !== 'worker') {
      return res.status(404).json({ success: false, message: 'Withdrawal request not found' });
    }
    if (withdrawal.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'This request has already been processed' });
    }

    const worker = await Worker.findOne({ _id: withdrawal.workerId, vendorId });
    if (!worker) {
      return res.status(404).json({ success: false, message: 'This request does not belong to one of your workers' });
    }

    if ((worker.wallet?.balance || 0) < withdrawal.amount) {
      return res.status(400).json({
        success: false,
        message: `Worker's balance (₹${worker.wallet?.balance || 0}) is less than the requested amount`
      });
    }

    worker.wallet.balance = parseFloat(((worker.wallet.balance || 0) - withdrawal.amount).toFixed(2));
    worker.wallet.totalWithdrawn = parseFloat(((worker.wallet.totalWithdrawn || 0) + withdrawal.amount).toFixed(2));
    await worker.save();

    withdrawal.status = 'approved';
    withdrawal.processedBy = vendorId;
    withdrawal.processedDate = new Date();
    withdrawal.transactionReference = transactionReference;
    withdrawal.adminNotes = notes;
    withdrawal.netAmount = withdrawal.amount;
    await withdrawal.save();

    const Transaction = require('../../models/Transaction');
    await Transaction.create({
      workerId: worker._id,
      vendorId,
      type: 'withdrawal',
      amount: withdrawal.amount,
      status: 'completed',
      paymentMethod: 'bank_transfer',
      description: `Withdrawal payout of ₹${withdrawal.amount} approved by vendor`,
      referenceId: transactionReference,
      metadata: { withdrawalId: withdrawal._id }
    });

    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        workerId: worker._id,
        type: 'worker_withdrawal_approved',
        title: '✅ Payout Approved',
        message: `Your withdrawal request of ₹${withdrawal.amount} has been approved.`,
        relatedId: withdrawal._id,
        relatedType: 'withdrawal'
      });
    } catch (notifyErr) {
      console.error('[approveWorkerWithdrawal] Notify error:', notifyErr);
    }

    res.status(200).json({ success: true, message: 'Withdrawal approved successfully', data: withdrawal });
  } catch (error) {
    console.error('Approve worker withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve withdrawal' });
  }
};

/**
 * POST /api/vendors/workers/withdrawals/:id/reject
 */
const rejectWorkerWithdrawal = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { id } = req.params;
    const { reason } = req.body;

    const Withdrawal = require('../../models/Withdrawal');
    const withdrawal = await Withdrawal.findById(id);
    if (!withdrawal || withdrawal.userType !== 'worker') {
      return res.status(404).json({ success: false, message: 'Withdrawal request not found' });
    }
    if (withdrawal.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'This request has already been processed' });
    }

    const worker = await Worker.findOne({ _id: withdrawal.workerId, vendorId });
    if (!worker) {
      return res.status(404).json({ success: false, message: 'This request does not belong to one of your workers' });
    }

    withdrawal.status = 'rejected';
    withdrawal.processedBy = vendorId;
    withdrawal.processedDate = new Date();
    withdrawal.rejectionReason = reason || 'Rejected by vendor';
    await withdrawal.save();

    try {
      const { createNotification } = require('../notificationControllers/notificationController');
      await createNotification({
        workerId: worker._id,
        type: 'worker_withdrawal_rejected',
        title: '❌ Payout Rejected',
        message: reason
          ? `Your withdrawal request of ₹${withdrawal.amount} was rejected. Reason: ${reason}`
          : `Your withdrawal request of ₹${withdrawal.amount} was rejected.`,
        relatedId: withdrawal._id,
        relatedType: 'withdrawal'
      });
    } catch (notifyErr) {
      console.error('[rejectWorkerWithdrawal] Notify error:', notifyErr);
    }

    res.status(200).json({ success: true, message: 'Withdrawal rejected' });
  } catch (error) {
    console.error('Reject worker withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject withdrawal' });
  }
};

module.exports = {
  getVendorWorkers,
  getVendorWorkerById,
  addWorker,
  linkWorker,
  updateWorker,
  removeWorker,
  getWorkerPerformance,
  getMyZones,
  getWorkerWithdrawals,
  approveWorkerWithdrawal,
  rejectWorkerWithdrawal
};

