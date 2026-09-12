const Worker = require('../../models/Worker');
const Booking = require('../../models/Booking');
const City = require('../../models/City');
const { validationResult } = require('express-validator');
const { WORKER_STATUS, BOOKING_STATUS, VENDOR_STATUS } = require('../../utils/constants');
const { createNotification } = require('../notificationControllers/notificationController');
const { getZoneMatchFilter } = require('../../utils/adminFilterHelper');

/**
 * Get all workers with filters and pagination
 */
const getAllWorkers = async (req, res) => {
  try {
    const {
      search,
      approvalStatus,
      isActive,
      page = 1,
      limit = 20
    } = req.query;

    // Build query — exclude soft-deleted workers (see deleteWorker); they only surface in the
    // Deleted Accounts Dashboard from here on.
    const query = { isDeleted: { $ne: true } };

    // CITY ADMIN FILTER: Restrict workers to assigned cities only if user is CITY_ADMIN
    if (req.user && req.user.role === 'CITY_ADMIN') {
      if (req.user.assignedCities && req.user.assignedCities.length > 0) {
        const cities = await City.find({ _id: { $in: req.user.assignedCities } });
        const cityNames = cities.map(c => new RegExp(`^${c.name}$`, 'i'));
        query['address.city'] = { $in: cityNames };
      } else {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: { page: parseInt(page), limit: parseInt(limit), total: 0, pages: 0 }
        });
      }
    }

    if (approvalStatus) {
      query.approvalStatus = approvalStatus;
    }
    if (req.query.type === 'labour') {
      query.vendorId = null;
    } else if (req.query.type === 'worker') {
      query.vendorId = { $ne: null };
    }
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }

    // Search by name, email, phone
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { serviceCategory: { $regex: search, $options: 'i' } }
      ];
    }

    // Zone scoping — this list matches either zoneId or zoneIds
    const zoneFilter = await getZoneMatchFilter(req.user, 'zoneId');
    if (Object.keys(zoneFilter).length > 0) {
      query.$and = (query.$and || []).concat([
        {
          $or: [
            { zoneId: zoneFilter.zoneId },
            { zoneIds: zoneFilter.zoneId }
          ]
        }
      ]);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get workers
    const workers = await Worker.find(query)
      .select('-password')
      .populate('serviceCategories', 'title slug')
      .populate('vendorId', 'name businessName phone email')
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
    console.error('Get all workers error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch workers. Please try again.'
    });
  }
};

/**
 * Get categories assigned to a specific vendor
 */
const getVendorCategories = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const Vendor = require('../../models/Vendor');
    const Category = require('../../models/Category');
    const Zone = require('../../models/Zone');

    const vendor = await Vendor.findById(vendorId)
      .select('service categories businessName name zoneId zoneIds zoneLocations')
      .populate('zoneIds', 'name')
      .populate('zoneId', 'name');

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Resolve vendor's assigned zones
    const vendorZonesMap = new Map();

    if (Array.isArray(vendor.zoneIds)) {
      vendor.zoneIds.forEach(z => {
        if (!z) return;
        const idStr = String(z._id || z);
        const nameStr = z.name || null;
        if (!vendorZonesMap.has(idStr)) {
          vendorZonesMap.set(idStr, { _id: idStr, name: nameStr });
        }
      });
    }

    if (vendor.zoneId) {
      const idStr = String(vendor.zoneId._id || vendor.zoneId);
      const nameStr = vendor.zoneId.name || null;
      if (!vendorZonesMap.has(idStr)) {
        vendorZonesMap.set(idStr, { _id: idStr, name: nameStr });
      }
    }

    if (Array.isArray(vendor.zoneLocations)) {
      vendor.zoneLocations.forEach(loc => {
        if (loc && loc.zoneId) {
          const idStr = String(loc.zoneId._id || loc.zoneId);
          if (!vendorZonesMap.has(idStr)) {
            vendorZonesMap.set(idStr, { _id: idStr, name: null });
          }
        }
      });
    }

    // Resolve any missing zone names from Zone collection
    const missingNameIds = [];
    for (const [idStr, zoneObj] of vendorZonesMap.entries()) {
      if (!zoneObj.name) {
        missingNameIds.push(idStr);
      }
    }
    if (missingNameIds.length > 0) {
      const resolvedZones = await Zone.find({ _id: { $in: missingNameIds } }).select('_id name');
      resolvedZones.forEach(rz => {
        const idStr = String(rz._id);
        if (vendorZonesMap.has(idStr)) {
          vendorZonesMap.set(idStr, { _id: idStr, name: rz.name });
        }
      });
    }

    const vendorZones = Array.from(vendorZonesMap.values()).map(z => ({
      _id: z._id,
      name: z.name || 'Unnamed Zone'
    }));

    const assignedCategories = Array.from(new Set([...(vendor.service || []), ...(vendor.categories || [])]));
    if (assignedCategories.length === 0) {
      return res.status(200).json({
        success: true,
        categories: [],
        zones: vendorZones,
        vendor: {
          _id: vendor._id,
          name: vendor.businessName || vendor.name
        }
      });
    }

    const objectIds = [];
    const strings = [];
    assignedCategories.forEach(cat => {
      if (!cat) return;
      const str = String(cat).trim();
      if (/^[0-9a-fA-F]{24}$/.test(str)) {
        objectIds.push(str);
      } else {
        strings.push(str);
      }
    });

    const conditions = [];
    if (objectIds.length > 0) {
      conditions.push({ _id: { $in: objectIds } });
    }
    if (strings.length > 0) {
      conditions.push({
        slug: { $in: strings.map(s => s.toLowerCase()) }
      });
      conditions.push({
        title: { $in: strings.map(s => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) }
      });
    }

    const query = {
      status: 'active',
      ...(conditions.length > 0 ? { $or: conditions } : {})
    };

    const categories = await Category.find(query).select('_id title slug');

    res.status(200).json({
      success: true,
      categories,
      zones: vendorZones,
      vendor: {
        _id: vendor._id,
        name: vendor.businessName || vendor.name
      }
    });
  } catch (error) {
    console.error('Get vendor categories error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch vendor categories'
    });
  }
};

/**
 * Create a new worker (labour) manually
 */
const createWorker = async (req, res) => {
  try {
    const { name, phone, serviceCategories, vendorId } = req.body;

    if (!name || !phone || !serviceCategories || serviceCategories.length === 0) {
      return res.status(400).json({ success: false, message: 'Name, phone, and at least one skill are required' });
    }

    const existingWorker = await Worker.findOne({ phone });
    if (existingWorker) {
      return res.status(400).json({ success: false, message: 'This phone number is already registered' });
    }

    // Same phone can't also belong to a Vendor — login always resolves a phone to one account
    // (Vendor takes priority unless it's an abandoned pending signup), so a worker sharing a
    // phone with any vendor record would be unable to log in as a worker.
    const Vendor = require('../../models/Vendor');
    const existingVendor = await Vendor.findOne({ phone, isDeleted: { $ne: true } }).select('_id');
    if (existingVendor) {
      return res.status(400).json({ success: false, message: 'This phone number is already registered as a vendor account.' });
    }

    let resolvedZoneId = req.body.zoneId || (req.user && req.user.zoneId) || (req.user?.assignedZones && req.user.assignedZones[0]) || null;
    let resolvedZoneIds = Array.isArray(req.body.zoneIds) && req.body.zoneIds.length > 0 ? req.body.zoneIds : (resolvedZoneId ? [resolvedZoneId] : []);
    let validVendorId = null;

    if (vendorId) {
      const vendorRecord = await Vendor.findById(vendorId).select('_id zoneId zoneIds zoneLocations');
      if (!vendorRecord) {
        return res.status(400).json({ success: false, message: 'Selected vendor does not exist' });
      }
      validVendorId = vendorRecord._id;

      // Build list of valid zone IDs for this vendor
      const vendorZoneSet = new Set([
        ...(Array.isArray(vendorRecord.zoneIds) ? vendorRecord.zoneIds.map(z => String(z)) : []),
        ...(vendorRecord.zoneId ? [String(vendorRecord.zoneId)] : []),
        ...(Array.isArray(vendorRecord.zoneLocations) ? vendorRecord.zoneLocations.map(l => String(l.zoneId)) : [])
      ]);

      // Filter zoneIds to vendor's zones
      if (Array.isArray(req.body.zoneIds) && req.body.zoneIds.length > 0) {
        resolvedZoneIds = req.body.zoneIds.filter(zid => vendorZoneSet.has(String(zid)));
      }

      if (resolvedZoneIds.length === 0) {
        if (req.body.zoneId && vendorZoneSet.has(String(req.body.zoneId))) {
          resolvedZoneIds = [req.body.zoneId];
        } else if (vendorRecord.zoneId) {
          resolvedZoneIds = [vendorRecord.zoneId];
        } else if (vendorRecord.zoneIds && vendorRecord.zoneIds.length > 0) {
          resolvedZoneIds = vendorRecord.zoneIds;
        }
      }

      resolvedZoneId = (req.body.zoneId && vendorZoneSet.has(String(req.body.zoneId)))
        ? req.body.zoneId
        : (resolvedZoneIds[0] || null);
    } else {
      if (Array.isArray(req.body.zoneIds) && req.body.zoneIds.length > 0) {
        resolvedZoneIds = req.body.zoneIds;
      }
      if (!resolvedZoneId && resolvedZoneIds.length > 0) {
        resolvedZoneId = resolvedZoneIds[0];
      }
    }

    // Handle profile photo upload if provided
    const cloudinaryService = require('../../services/cloudinaryService');
    let profilePhotoUrl = null;
    if (req.body.profilePhoto) {
      if (req.body.profilePhoto.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(req.body.profilePhoto, { folder: 'workers/profiles' });
        if (uploadRes.success) profilePhotoUrl = uploadRes.url;
      } else {
        profilePhotoUrl = req.body.profilePhoto;
      }
    }

    // Handle aadhar document upload if provided
    let aadharDocUrl = null;
    if (req.body.aadhar && req.body.aadhar.document) {
      if (req.body.aadhar.document.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(req.body.aadhar.document, { folder: 'workers/documents' });
        if (uploadRes.success) aadharDocUrl = uploadRes.url;
      } else {
        aadharDocUrl = req.body.aadhar.document;
      }
    }

    // Prepare worker data
    const workerData = {
      name,
      phone,
      serviceCategories,
      approvalStatus: req.body.approvalStatus || 'approved',
      isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : true,
      status: req.body.status || 'OFFLINE',
      isPhoneVerified: true, // Admin created, assume verified
      vendorId: validVendorId,
      zoneId: resolvedZoneId,
      zoneIds: resolvedZoneIds,
      profilePhoto: profilePhotoUrl,
      email: req.body.email || null,
      address: req.body.address || {},
      aadhar: {
        number: req.body.aadhar?.number || null,
        document: aadharDocUrl
      }
    };

    const worker = new Worker(workerData);
    await worker.save();

    const createdWorker = await Worker.findById(worker._id)
      .populate('serviceCategories', 'title slug')
      .populate('vendorId', 'name businessName phone email')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name');

    res.status(201).json({
      success: true,
      message: 'Worker created successfully',
      data: createdWorker
    });
  } catch (error) {
    console.error('Create worker error:', error);

    // Handle duplicate key error (MongoDB error code 11000)
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({
        success: false,
        message: `This ${field} is already registered. Please use a different one.`
      });
    }

    // If validation error, send specific message
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(val => val.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }

    res.status(500).json({
      success: false,
      message: 'Internal server error while creating account',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

/**
 * Get worker details
 */
const getWorkerDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const worker = await Worker.findById(id)
      .select('-password')
      .populate('serviceCategories', 'title slug')
      .populate('vendorId', 'name businessName phone email')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name');

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    // Get worker booking stats
    const jobStats = await Booking.aggregate([
      {
        $match: { workerId: worker._id }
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
          // Assuming workers might get paid or we just track job value
          totalJobValue: {
            $sum: '$finalAmount'
          }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: {
        worker,
        stats: jobStats[0] || {
          totalJobs: 0,
          completedJobs: 0,
          totalJobValue: 0
        }
      }
    });
  } catch (error) {
    console.error('Get worker details error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker details. Please try again.'
    });
  }
};

/**
 * Update worker profile (admin)
 */
const updateWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const worker = await Worker.findById(id);

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    const {
      name,
      phone,
      email,
      vendorId,
      zoneId,
      zoneIds,
      serviceCategories,
      address,
      aadhar,
      profilePhoto,
      approvalStatus,
      isActive,
      status
    } = req.body;

    // Check phone uniqueness if phone is changed
    if (phone && phone !== worker.phone) {
      const existingWorker = await Worker.findOne({ phone, _id: { $ne: id }, isDeleted: { $ne: true } });
      if (existingWorker) {
        return res.status(400).json({
          success: false,
          message: 'This phone number is already registered to another worker'
        });
      }
      const Vendor = require('../../models/Vendor');
      const existingVendor = await Vendor.findOne({ phone, isDeleted: { $ne: true } });
      if (existingVendor) {
        return res.status(400).json({
          success: false,
          message: 'This phone number is already registered as a vendor account'
        });
      }
      worker.phone = phone;
    }

    if (name) worker.name = name;
    if (email !== undefined) worker.email = email || null;

    // Handle vendor reassignment / unassignment & zone scoping
    let currentVendorId = worker.vendorId;
    if (vendorId !== undefined) {
      if (vendorId) {
        const Vendor = require('../../models/Vendor');
        const vendorRecord = await Vendor.findById(vendorId).select('_id zoneId zoneIds zoneLocations');
        if (!vendorRecord) {
          return res.status(400).json({ success: false, message: 'Selected vendor does not exist' });
        }
        worker.vendorId = vendorRecord._id;
        currentVendorId = vendorRecord._id;

        const vendorZoneSet = new Set([
          ...(Array.isArray(vendorRecord.zoneIds) ? vendorRecord.zoneIds.map(z => String(z)) : []),
          ...(vendorRecord.zoneId ? [String(vendorRecord.zoneId)] : []),
          ...(Array.isArray(vendorRecord.zoneLocations) ? vendorRecord.zoneLocations.map(l => String(l.zoneId)) : [])
        ]);

        if (zoneId && vendorZoneSet.has(String(zoneId))) {
          worker.zoneId = zoneId;
        } else if (!worker.zoneId || !vendorZoneSet.has(String(worker.zoneId))) {
          worker.zoneId = vendorRecord.zoneId || (vendorRecord.zoneIds && vendorRecord.zoneIds[0]) || null;
        }

        if (Array.isArray(zoneIds)) {
          const filtered = zoneIds.filter(zid => vendorZoneSet.has(String(zid)));
          worker.zoneIds = filtered;
          worker.zoneId = (zoneId && filtered.includes(zoneId)) ? zoneId : (filtered[0] || null);
        } else if (zoneId !== undefined) {
          if (zoneId && vendorZoneSet.has(String(zoneId))) {
            worker.zoneId = zoneId;
            worker.zoneIds = [zoneId];
          } else {
            worker.zoneId = vendorRecord.zoneId || (vendorRecord.zoneIds && vendorRecord.zoneIds[0]) || null;
            worker.zoneIds = worker.zoneId ? [worker.zoneId] : [];
          }
        }
      } else {
        worker.vendorId = null;
        currentVendorId = null;
      }
    }

    // If independent labour (no vendor), allow setting zone directly
    if (!currentVendorId && (zoneId !== undefined || zoneIds !== undefined)) {
      if (Array.isArray(zoneIds)) {
        worker.zoneIds = zoneIds;
        worker.zoneId = (zoneId && zoneIds.includes(zoneId)) ? zoneId : (zoneIds[0] || null);
      } else if (zoneId !== undefined) {
        worker.zoneId = zoneId || null;
        worker.zoneIds = zoneId ? [zoneId] : [];
      }
    } else if (currentVendorId && (zoneId !== undefined || zoneIds !== undefined) && vendorId === undefined) {
      // Worker already belongs to a vendor, validate zoneId against vendor's zones
      const Vendor = require('../../models/Vendor');
      const vendorRecord = await Vendor.findById(currentVendorId).select('_id zoneId zoneIds zoneLocations');
      if (vendorRecord) {
        const vendorZoneSet = new Set([
          ...(Array.isArray(vendorRecord.zoneIds) ? vendorRecord.zoneIds.map(z => String(z)) : []),
          ...(vendorRecord.zoneId ? [String(vendorRecord.zoneId)] : []),
          ...(Array.isArray(vendorRecord.zoneLocations) ? vendorRecord.zoneLocations.map(l => String(l.zoneId)) : [])
        ]);
        if (Array.isArray(zoneIds)) {
          const filtered = zoneIds.filter(zid => vendorZoneSet.has(String(zid)));
          worker.zoneIds = filtered;
          worker.zoneId = (zoneId && filtered.includes(zoneId)) ? zoneId : (filtered[0] || null);
        } else if (zoneId !== undefined) {
          if (zoneId && vendorZoneSet.has(String(zoneId))) {
            worker.zoneId = zoneId;
            worker.zoneIds = [zoneId];
          }
        }
      }
    }

    if (serviceCategories && Array.isArray(serviceCategories)) {
      worker.serviceCategories = serviceCategories;
    }

    if (address && typeof address === 'object') {
      worker.address = {
        addressLine1: address.addressLine1 !== undefined ? address.addressLine1 : (worker.address?.addressLine1 || ''),
        city: address.city !== undefined ? address.city : (worker.address?.city || ''),
        state: address.state !== undefined ? address.state : (worker.address?.state || ''),
        pincode: address.pincode !== undefined ? address.pincode : (worker.address?.pincode || '')
      };
    }

    const cloudinaryService = require('../../services/cloudinaryService');

    // Handle Aadhar
    if (aadhar) {
      let aadharDocUrl = aadhar.document !== undefined ? aadhar.document : worker.aadhar?.document;
      if (aadharDocUrl && aadharDocUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(aadharDocUrl, { folder: 'workers/documents' });
        if (uploadRes.success) aadharDocUrl = uploadRes.url;
      }
      worker.aadhar = {
        number: aadhar.number !== undefined ? aadhar.number : (worker.aadhar?.number || null),
        document: aadharDocUrl || null
      };
    }

    // Handle Profile Photo
    if (profilePhoto !== undefined) {
      let photoUrl = profilePhoto;
      if (photoUrl && photoUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(photoUrl, { folder: 'workers/profiles' });
        if (uploadRes.success) photoUrl = uploadRes.url;
      }
      worker.profilePhoto = photoUrl || null;
    }

    if (approvalStatus) worker.approvalStatus = approvalStatus;
    if (isActive !== undefined) {
      worker.isActive = Boolean(isActive);
      if (!worker.isActive) {
        worker.status = 'inactive';
      } else if (worker.status === 'inactive') {
        worker.status = 'active';
      }
    }
    if (status) worker.status = status;

    await worker.save();

    const updatedWorker = await Worker.findById(worker._id)
      .populate('serviceCategories', 'title slug')
      .populate('vendorId', 'name businessName phone email')
      .populate('zoneId', 'name')
      .populate('zoneIds', 'name');

    res.status(200).json({
      success: true,
      message: 'Worker profile updated successfully',
      data: updatedWorker
    });
  } catch (error) {
    console.error('Update worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update worker profile'
    });
  }
};

/**
 * Approve worker registration
 */
const approveWorker = async (req, res) => {
  try {
    const { id } = req.params;

    const worker = await Worker.findById(id);

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    worker.approvalStatus = 'approved';
    worker.isActive = true;
    if (worker.status === 'inactive' || worker.status === 'suspended') {
      worker.status = 'active';
    }
    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker registration approved successfully',
      data: worker
    });
  } catch (error) {
    console.error('Approve worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to approve worker. Please try again.'
    });
  }
};

/**
 * Reject worker registration
 */
const rejectWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    const worker = await Worker.findById(id);

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    worker.approvalStatus = 'rejected';
    worker.isActive = false;
    worker.status = 'inactive';
    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker registration rejected successfully',
      data: worker
    });
  } catch (error) {
    console.error('Reject worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reject worker. Please try again.'
    });
  }
};

/**
 * Suspend worker
 */
const suspendWorker = async (req, res) => {
  try {
    const { id } = req.params;

    const worker = await Worker.findById(id);

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    worker.approvalStatus = 'suspended';
    worker.isActive = false;
    worker.status = 'suspended';
    await worker.save();

    res.status(200).json({
      success: true,
      message: 'Worker suspended successfully',
      data: worker
    });
  } catch (error) {
    console.error('Suspend worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to suspend worker. Please try again.'
    });
  }
};

/**
 * Get worker jobs
 */
const getWorkerJobs = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, page = 1, limit = 20 } = req.query;

    const query = { workerId: id };
    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const jobs = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('userId', 'name phone')
      .populate('serviceId', 'title iconUrl')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Booking.countDocuments(query);

    res.status(200).json({
      success: true,
      data: jobs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get worker jobs error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker jobs.'
    });
  }
};

/**
 * Get worker earnings
 */
const getWorkerEarnings = async (req, res) => {
  // Placeholder for now, can be expanded if we track granular worker earnings
  res.status(200).json({
    success: true,
    data: {
      totalEarnings: 0
    }
  });
};

/**
 * Pay worker manually
 */
const payWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, reference, notes } = req.body;

    if (!amount || isNaN(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid amount'
      });
    }

    const worker = await Worker.findById(id);
    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    // Update wallet balance
    // Assuming balance is amount owed to Admin? 
    // Usually admin pays worker, so worker balance increases or decreases?
    // In this system, vendor owes admin (negative balance).
    // For workers, positive balance probably means earnings they can withdraw.
    // If admin pays them, it should reduce their pending balance or just reflect as a transaction.
    // If the user says "pay worker", it usually means adding money to their wallet or clearing dues.

    if (!worker.wallet) worker.wallet = { balance: 0 };
    worker.wallet.balance += parseFloat(amount);

    await worker.save();

    res.status(200).json({
      success: true,
      message: `Successfully recorded payment of ₹${amount} to ${worker.name}`,
      data: {
        balance: worker.wallet.balance
      }
    });
  } catch (error) {
    console.error('Pay worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to process payment. Please try again.'
    });
  }
};

/**
 * Get all worker jobs (global)
 */
const getAllWorkerJobs = async (req, res) => {
  try {
    const { status, page = 1, limit = 20, search, type } = req.query;

    const query = {};
    if (status) {
      query.status = status;
    }

    // Identify which workers we care about
    const workerQuery = {};
    if (type === 'labour') {
      workerQuery.vendorId = null;
    } else if (type === 'worker') {
      workerQuery.vendorId = { $ne: null };
    }

    // If search is provided, add it to workerQuery
    if (search) {
      workerQuery.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } }
      ];
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Only lookup workers if there's a type filter or search filter
    if (Object.keys(workerQuery).length > 0) {
      const workers = await Worker.find(workerQuery).select('_id');
      const workerIds = workers.map(w => w._id);
      query.workerId = { $in: workerIds };
    }

    const jobs = await Booking.find(query)
      .select('-workPhotos -reachedPhotos -serviceImages -reviewImages -potentialVendors -workDoneDetails')
      .populate('workerId', 'name phone profileImage')
      .populate('vendorId', 'name businessName phone email')
      .populate('userId', 'name phone')
      .populate('serviceId', 'title iconUrl')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Booking.countDocuments(query);

    res.status(200).json({
      success: true,
      data: jobs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get all worker jobs error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch all worker jobs.'
    });
  }
};

/**
 * Get worker payments summary
 */
const getWorkerPaymentsSummary = async (req, res) => {
  try {
    const workers = await Worker.find({
      isDeleted: { $ne: true }
    })
      .select('name phone wallet email serviceCategory approvalStatus status')
      .lean();

    const workerIds = workers.map(w => w._id);

    // Aggregate completed booking earnings per worker
    const bookingStats = await Booking.aggregate([
      {
        $match: {
          workerId: { $in: workerIds },
          status: BOOKING_STATUS.COMPLETED
        }
      },
      {
        $group: {
          _id: '$workerId',
          totalEarnings: { $sum: '$finalAmount' }
        }
      }
    ]);

    const statsMap = new Map(bookingStats.map(s => [s._id.toString(), s.totalEarnings]));

    const resultData = workers.map(w => {
      const totalEarnings = statsMap.get(w._id.toString()) || 0;
      return {
        ...w,
        wallet: {
          balance: w.wallet?.balance || 0,
          totalEarnings: totalEarnings
        }
      };
    });

    res.status(200).json({
      success: true,
      data: resultData
    });
  } catch (error) {
    console.error('Get worker payments summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch worker payments summary.'
    });
  }
};

/**
 * Toggle worker active status
 */
const toggleWorkerStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body; // Expecting { isActive: true/false }

    const worker = await Worker.findById(id);

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    const activeBool = Boolean(isActive);
    worker.isActive = activeBool;
    if (!activeBool) {
      worker.status = 'inactive';
    } else if (worker.status === 'inactive') {
      worker.status = 'active';
    }
    await worker.save();

    res.status(200).json({
      success: true,
      message: `Worker ${activeBool ? 'activated' : 'deactivated'} successfully`,
      data: worker
    });
  } catch (error) {
    console.error('Toggle worker status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update worker status'
    });
  }
};

/**
 * Delete worker details
 */
const deleteWorker = async (req, res) => {
  try {
    const { id } = req.params;

    // Soft delete — same reasoning as adminVendorController.deleteVendor: keeps the worker
    // visible in the Deleted Accounts Dashboard with its booking history instead of a silent,
    // unrecoverable hard delete.
    const worker = await Worker.findByIdAndUpdate(id, {
      isDeleted: true,
      deletedAt: new Date(),
      status: 'inactive'
    });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: 'Worker not found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Worker deleted successfully'
    });
  } catch (error) {
    console.error('Delete worker error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete worker'
    });
  }
};

module.exports = {
  getAllWorkers,
  getWorkerDetails,
  approveWorker,
  rejectWorker,
  suspendWorker,
  getWorkerJobs,
  getWorkerEarnings,
  payWorker,
  getAllWorkerJobs,
  getWorkerPaymentsSummary,
  toggleWorkerStatus,
  deleteWorker,
  createWorker,
  updateWorker,
  getVendorCategories
};
