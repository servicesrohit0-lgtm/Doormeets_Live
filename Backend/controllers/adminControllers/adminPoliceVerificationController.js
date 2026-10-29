const Vendor = require('../../models/Vendor');
const { getVendorQueryFilter, addScope } = require('../../utils/adminFilterHelper');
const { handleCityAdminApproval } = require('../../utils/approvalInterceptor');
const { createNotification } = require('../notificationControllers/notificationController');

/**
 * Get all vendors with submitted police verifications
 */
const getPendingVerifications = async (req, res) => {
  try {
    const { status = 'submitted', page = 1, limit = 10 } = req.query;
    
    const query = {
      'policeVerification.status': status
    };

    const vendorFilter = await getVendorQueryFilter(req.user);
    addScope(query, vendorFilter);

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const vendors = await Vendor.find(query)
      .select('name phone policeVerification createdAt')
      .sort({ 'policeVerification.submittedAt': -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Vendor.countDocuments(query);

    res.status(200).json({
      success: true,
      data: vendors,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });

  } catch (error) {
    console.error('Get pending verifications error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch verifications.' });
  }
};

const approveVerification = async (req, res) => {
  try {
    const { id } = req.params;
    const { documentUrl } = req.body;
    
    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found.' });
    }

    // Intercept Zone Admin actions for Super Admin approval
    const intercepted = await handleCityAdminApproval(req, res, {
      requestType: 'vendor_approval',
      zoneId: vendor.zoneId || (vendor.zoneIds && vendor.zoneIds[0]),
      proposedData: {
        vendorId: vendor._id,
        vendorName: vendor.name,
        businessName: vendor.businessName,
        phone: vendor.phone,
        action: 'police_verification_approve'
      },
      notes: `Zone Admin requested police verification approval for vendor ${vendor.name}`
    });
    if (intercepted) return;

    if (vendor.policeVerification?.method === 'admin' && !vendor.policeVerification.documentUrl && !documentUrl) {
      return res.status(400).json({ success: false, message: 'Police verification document is required for Admin method.' });
    }

    const updateFields = {
      'policeVerification.status': 'approved',
      'policeVerification.rejectionReason': null
    };
    if (documentUrl) {
      updateFields['policeVerification.documentUrl'] = documentUrl;
    }

    await Vendor.findByIdAndUpdate(id, { $set: updateFields });

    // Send notification to vendor
    createNotification({
      type: 'police_verification_approved',
      title: 'Police Verification Approved',
      message: 'Your police verification document has been approved! You can now proceed to the next step.',
      vendorId: vendor._id,
      relatedId: vendor._id,
      relatedType: 'vendor'
    }).catch(err => console.error('Notification error:', err));

    res.status(200).json({
      success: true,
      message: 'Police verification approved successfully.'
    });

  } catch (error) {
    console.error('Approve verification error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve verification.' });
  }
};

/**
 * Reject Police Verification
 */
const rejectVerification = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason) {
      return res.status(400).json({ success: false, message: 'Rejection reason is required.' });
    }

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found.' });
    }

    await Vendor.findByIdAndUpdate(id, {
      $set: {
        'policeVerification.status': 'rejected',
        'policeVerification.rejectionReason': reason
      }
    });

    // Send notification to vendor
    createNotification({
      type: 'police_verification_rejected',
      title: 'Police Verification Rejected',
      message: `Your police verification was rejected. Reason: ${reason}`,
      vendorId: vendor._id,
      relatedId: vendor._id,
      relatedType: 'vendor'
    }).catch(err => console.error('Notification error:', err));

    res.status(200).json({
      success: true,
      message: 'Police verification rejected successfully.'
    });

  } catch (error) {
    console.error('Reject verification error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject verification.' });
  }
};

/**
 * Update / Replace Police Verification Document (Admin)
 */
const updateVerificationDocument = async (req, res) => {
  try {
    const { id } = req.params;
    const { documentUrl, status } = req.body;

    if (!documentUrl) {
      return res.status(400).json({ success: false, message: 'Document URL is required.' });
    }

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found.' });
    }

    const updateFields = {
      'policeVerification.documentUrl': documentUrl,
      'policeVerification.submittedAt': new Date()
    };

    if (status) {
      updateFields['policeVerification.status'] = status;
      if (status === 'approved') {
        updateFields['policeVerification.rejectionReason'] = null;
      }
    } else if (vendor.policeVerification?.status === 'rejected' || vendor.policeVerification?.status === 'pending') {
      updateFields['policeVerification.status'] = 'submitted';
      updateFields['policeVerification.rejectionReason'] = null;
    }

    const updatedVendor = await Vendor.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { new: true }
    );

    res.status(200).json({
      success: true,
      message: 'Police verification document updated successfully.',
      policeVerification: updatedVendor.policeVerification
    });
  } catch (error) {
    console.error('Update verification document error:', error);
    res.status(500).json({ success: false, message: 'Failed to update police verification document.' });
  }
};

module.exports = {
  getPendingVerifications,
  approveVerification,
  rejectVerification,
  updateVerificationDocument
};
