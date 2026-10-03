const VendorOfflineRequest = require('../../models/VendorOfflineRequest');
const Zone = require('../../models/Zone');
const { getVendorIdScope, isVendorInScope } = require('../../utils/adminFilterHelper');
const { formatRequest, adminReview } = require('../../services/vendorOfflineService');
const { createNotification } = require('../notificationControllers/notificationController');

const formatVendorForAdmin = (vendorDoc, zoneMap = {}) => {
  if (!vendorDoc || typeof vendorDoc !== 'object') return null;

  const zoneIds = [
    ...(vendorDoc.zoneId ? [String(vendorDoc.zoneId)] : []),
    ...((vendorDoc.zoneIds || []).map((z) => String(z._id || z)))
  ];
  const uniqueZoneIds = [...new Set(zoneIds)];
  const zones = uniqueZoneIds
    .map((id) => zoneMap[id])
    .filter(Boolean);

  const services = [
    ...(Array.isArray(vendorDoc.service) ? vendorDoc.service : []),
    ...(Array.isArray(vendorDoc.categories) ? vendorDoc.categories : [])
  ].filter(Boolean);
  const uniqueServices = [...new Set(services)];

  const addr = vendorDoc.address || {};
  const locationParts = [addr.city, addr.state, addr.pincode].filter(Boolean);

  return {
    id: vendorDoc._id,
    name: vendorDoc.name || '',
    businessName: vendorDoc.businessName || '',
    phone: vendorDoc.phone || '',
    email: vendorDoc.email || '',
    profilePhoto: vendorDoc.profilePhoto || null,
    approvalStatus: vendorDoc.approvalStatus || '',
    isOnline: !!vendorDoc.isOnline,
    availability: vendorDoc.availability || '',
    currentLevel: vendorDoc.currentLevel || vendorDoc.level || '',
    rating: vendorDoc.rating ?? null,
    totalJobs: vendorDoc.totalJobs ?? 0,
    isSubscriptionActive: !!vendorDoc.isSubscriptionActive,
    services: uniqueServices,
    zones,
    zoneNames: zones.map((z) => z.name).join(', ') || '—',
    address: {
      fullAddress: addr.fullAddress || [addr.addressLine1, addr.addressLine2, addr.landmark].filter(Boolean).join(', ') || '',
      city: addr.city || '',
      state: addr.state || '',
      pincode: addr.pincode || '',
      locationLabel: locationParts.join(', ') || '—'
    }
  };
};

const buildZoneMap = async (requests) => {
  const zoneIdSet = new Set();
  for (const r of requests) {
    const v = r.vendorId;
    if (!v || typeof v !== 'object') continue;
    if (v.zoneId) zoneIdSet.add(String(v.zoneId));
    (v.zoneIds || []).forEach((z) => zoneIdSet.add(String(z._id || z)));
  }
  if (zoneIdSet.size === 0) return {};
  const zones = await Zone.find({ _id: { $in: [...zoneIdSet] } }).select('name').lean();
  return zones.reduce((acc, z) => {
    acc[String(z._id)] = { id: z._id, name: z.name };
    return acc;
  }, {});
};

/**
 * GET /api/admin/vendor-offline-requests
 */
const getAllOfflineRequests = async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    // Zone/City admins only see requests from vendors inside their own scope.
    const scope = await getVendorIdScope(req.user);
    const query = { ...scope };
    if (status && ['pending', 'approved', 'rejected', 'cancelled', 'active', 'completed'].includes(status)) {
      query.status = status;
    }

    const vendorFields = 'name businessName phone email profilePhoto approvalStatus isOnline availability service categories currentLevel level zoneId zoneIds rating totalJobs isSubscriptionActive address';

    const [requests, total, pendingCount, approvedCount, activeCount] = await Promise.all([
      VendorOfflineRequest.find(query)
        .populate('vendorId', vendorFields)
        .populate('reviewedBy', 'name email')
        .populate('cancelledBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean(),
      VendorOfflineRequest.countDocuments(query),
      VendorOfflineRequest.countDocuments({ ...scope, status: 'pending' }),
      VendorOfflineRequest.countDocuments({ ...scope, status: 'approved' }),
      VendorOfflineRequest.countDocuments({ ...scope, status: 'active' })
    ]);

    const zoneMap = await buildZoneMap(requests);

    res.status(200).json({
      success: true,
      total,
      pendingCount,
      approvedCount,
      activeCount,
      page: parseInt(page, 10),
      pages: Math.ceil(total / parseInt(limit, 10)),
      requests: requests.map((r) => ({
        ...formatRequest(r),
        vendor: formatVendorForAdmin(r.vendorId, zoneMap),
        reviewedBy: r.reviewedBy ? { id: r.reviewedBy._id, name: r.reviewedBy.name, email: r.reviewedBy.email } : null,
        cancelledBy: r.cancelledBy ? { id: r.cancelledBy._id, name: r.cancelledBy.name, email: r.cancelledBy.email } : null
      }))
    });
  } catch (error) {
    console.error('Admin get offline requests error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch offline requests.' });
  }
};

const getPendingCount = async (req, res) => {
  try {
    const pendingCount = await VendorOfflineRequest.countDocuments({ ...(await getVendorIdScope(req.user)), status: 'pending' });
    res.status(200).json({ success: true, pendingCount });
  } catch (error) {
    console.error('Offline pending count error:', error);
    res.status(500).json({ success: false, message: 'Failed to get count.' });
  }
};

/**
 * PATCH /api/admin/vendor-offline-requests/:id
 * Body: { action: 'approve'|'reject'|'cancel', adminNote?: string }
 */
const updateOfflineRequest = async (req, res) => {
  try {
    const { action, adminNote } = req.body;
    if (!['approve', 'reject', 'cancel'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be approve, reject, or cancel.' });
    }

    const target = await VendorOfflineRequest.findById(req.params.id).select('vendorId').lean();
    if (target && !(await isVendorInScope(req.user, target.vendorId))) {
      return res.status(403).json({ success: false, message: 'This request is outside your assigned zone.' });
    }

    const result = await adminReview({
      requestId: req.params.id,
      action,
      adminId: req.user.id,
      adminNote
    });

    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, message: result.message });
    }

    const request = result.request;
    const vendorId = request.vendorId;

    const messages = {
      approve: 'Your scheduled offline request has been approved.',
      reject: 'Your scheduled offline request was rejected.',
      cancel: 'Your approved offline schedule was cancelled by admin. You are back online.'
    };

    try {
      await createNotification({
        vendorId,
        type: 'vendor_offline_request',
        title: action === 'approve' ? 'Offline Approved' : action === 'reject' ? 'Offline Rejected' : 'Offline Cancelled',
        message: adminNote ? `${messages[action]} Note: ${adminNote}` : messages[action],
        relatedId: request._id,
        relatedType: 'vendor_offline_request',
        pushData: {
          type: 'vendor_offline_request',
          link: '/vendor/offline-schedule'
        }
      });
    } catch (notifyErr) {
      console.error('[AdminOffline] Vendor notify failed:', notifyErr.message);
    }

    res.status(200).json({
      success: true,
      message: `Request ${action}${action.endsWith('e') ? 'd' : 'ed'} successfully.`,
      request: formatRequest(request)
    });
  } catch (error) {
    console.error('Admin update offline request error:', error);
    res.status(500).json({ success: false, message: 'Failed to update request.' });
  }
};

module.exports = {
  getAllOfflineRequests,
  getPendingCount,
  updateOfflineRequest
};
