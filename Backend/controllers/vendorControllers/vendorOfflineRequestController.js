const VendorOfflineRequest = require('../../models/VendorOfflineRequest');
const { validationResult } = require('express-validator');
const {
  validatePayload,
  formatRequest,
  getVendorOfflineSummary,
  getAdminBookingSlotConfig,
  groupSlotStartsIntoRanges
} = require('../../services/vendorOfflineService');
const { createNotification } = require('../notificationControllers/notificationController');

const notifyAdminsOfflineRequest = async (req, count) => {
  try {
    const Admin = require('../../models/Admin');
    const admins = await Admin.find({ isActive: true, role: { $in: ['SUPER_ADMIN', 'super_admin', 'admin', 'ADMIN'] } })
      .select('_id')
      .lean();
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          adminId: admin._id,
          type: 'vendor_offline_request',
          title: 'Vendor Offline Request',
          message: `${req.user.name || req.user.businessName || 'A vendor'} requested scheduled offline time${count > 1 ? ` (${count} slot windows)` : ''}.`,
          relatedType: 'vendor_offline_request',
          pushData: { type: 'vendor_offline_request', link: '/admin/vendor-offline-requests' }
        }).catch(() => {})
      )
    );
  } catch (notifyErr) {
    console.error('[OfflineRequest] Admin notify failed:', notifyErr.message);
  }
};

/**
 * GET /api/vendors/offline-requests
 */
const getMyOfflineRequests = async (req, res) => {
  try {
    if (req.userRole === 'WORKER' || req.user?.role === 'WORKER') {
      return res.status(403).json({ success: false, message: 'Workers use the simple online toggle.' });
    }

    const summary = await getVendorOfflineSummary(req.user.id);
    res.status(200).json({ success: true, ...summary });
  } catch (error) {
    console.error('Get offline requests error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch offline requests.' });
  }
};

/**
 * POST /api/vendors/offline-requests
 */
const submitOfflineRequest = async (req, res) => {
  try {
    if (req.userRole === 'WORKER' || req.user?.role === 'WORKER') {
      return res.status(403).json({ success: false, message: 'Workers use the simple online toggle.' });
    }

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const vendorId = req.user.id;
    const validation = await validatePayload(vendorId, req.body);
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const request = await VendorOfflineRequest.create({
      vendorId,
      ...validation.data,
      status: 'pending'
    });

    try {
      const Admin = require('../../models/Admin');
      const admins = await Admin.find({ isActive: true, role: { $in: ['SUPER_ADMIN', 'super_admin', 'admin', 'ADMIN'] } })
        .select('_id')
        .lean();
      await Promise.all(
        admins.map((admin) =>
          createNotification({
            adminId: admin._id,
            type: 'vendor_offline_request',
            title: 'Vendor Offline Request',
            message: `${req.user.name || req.user.businessName || 'A vendor'} requested scheduled offline time.`,
            relatedId: request._id,
            relatedType: 'vendor_offline_request',
            pushData: { type: 'vendor_offline_request', link: '/admin/vendor-offline-requests' }
          }).catch(() => {})
        )
      );
    } catch (notifyErr) {
      console.error('[OfflineRequest] Admin notify failed:', notifyErr.message);
    }

    res.status(201).json({
      success: true,
      message: 'Offline request submitted. It will apply only after admin approval.',
      request: formatRequest(request)
    });
  } catch (error) {
    console.error('Submit offline request error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit offline request.' });
  }
};

/**
 * POST /api/vendors/offline-requests/batch
 * Multi-select version of submitOfflineRequest — vendor picks individual slot buttons (like the
 * user-side "Select Time Slot" grid) instead of one contiguous start/end range. Adjacent picks
 * are merged into a single window; separated picks become separate windows — each window is its
 * own VendorOfflineRequest row since the schema stores one contiguous range per request.
 * Body: { startDate: 'YYYY-MM-DD', slotStarts: ['10:00', '14:00', ...], reason }
 */
const submitOfflineRequestBatch = async (req, res) => {
  try {
    if (req.userRole === 'WORKER' || req.user?.role === 'WORKER') {
      return res.status(403).json({ success: false, message: 'Workers use the simple online toggle.' });
    }

    const vendorId = req.user.id;
    const { startDate, slotStarts, reason } = req.body;

    if (!Array.isArray(slotStarts) || slotStarts.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one slot.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) {
      return res.status(400).json({ success: false, message: 'startDate must be YYYY-MM-DD.' });
    }

    const slotConfig = await getAdminBookingSlotConfig();
    const ranges = groupSlotStartsIntoRanges(slotStarts, slotConfig.slots);
    if (ranges.length === 0) {
      return res.status(400).json({ success: false, message: 'None of the selected slots are valid booking slots.' });
    }

    // Validate every window up front — if one overlaps an existing request, reject the whole
    // batch rather than partially creating some windows and silently dropping others.
    const validated = [];
    for (const range of ranges) {
      const validation = await validatePayload(vendorId, {
        type: 'hours',
        startDate,
        endDate: startDate,
        startTime: range.startTime,
        endTime: range.endTime,
        reason
      });
      if (!validation.ok) {
        return res.status(400).json({ success: false, message: validation.message });
      }
      validated.push(validation.data);
    }

    const created = [];
    for (const data of validated) {
      const request = await VendorOfflineRequest.create({ vendorId, ...data, status: 'pending' });
      created.push(request);
    }

    await notifyAdminsOfflineRequest(req, created.length);

    res.status(201).json({
      success: true,
      message: `${created.length} offline window${created.length > 1 ? 's' : ''} submitted. They will apply only after admin approval.`,
      requests: created.map(formatRequest)
    });
  } catch (error) {
    console.error('Submit batch offline request error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit offline request.' });
  }
};

/**
 * DELETE /api/vendors/offline-requests/:id — vendor cancels own pending request
 */
const cancelMyOfflineRequest = async (req, res) => {
  try {
    if (req.userRole === 'WORKER' || req.user?.role === 'WORKER') {
      return res.status(403).json({ success: false, message: 'Not applicable for workers.' });
    }

    const request = await VendorOfflineRequest.findOne({
      _id: req.params.id,
      vendorId: req.user.id
    });

    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'Only pending requests can be cancelled.' });
    }

    request.status = 'cancelled';
    request.cancelledAt = new Date();
    await request.save();

    res.status(200).json({
      success: true,
      message: 'Offline request cancelled.',
      request: formatRequest(request)
    });
  } catch (error) {
    console.error('Cancel offline request error:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel request.' });
  }
};

module.exports = {
  getMyOfflineRequests,
  submitOfflineRequest,
  submitOfflineRequestBatch,
  cancelMyOfflineRequest
};
