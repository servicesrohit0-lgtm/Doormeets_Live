const VendorPrivacyPolicy = require('../../models/VendorPrivacyPolicy');
const Vendor = require('../../models/Vendor');

/**
 * Should the post-registration privacy policy page be shown, and with what content?
 * GET /api/public/vendor-privacy-policy
 *
 * `show` is false when no policy is set up or admin switched it off.
 */
const getVendorPrivacyPolicy = async (req, res) => {
  try {
    const policy = await VendorPrivacyPolicy.findOne().lean();
    if (!policy || !policy.isActive || !String(policy.content || '').trim()) {
      return res.status(200).json({ success: true, show: false });
    }
    res.status(200).json({
      success: true,
      show: true,
      policy: { title: policy.title, content: policy.content, version: policy.version || 1 }
    });
  } catch (error) {
    console.error('Error fetching vendor privacy policy:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch privacy policy' });
  }
};

/**
 * Record that the logged-in vendor agreed to the privacy policy.
 * POST /api/vendors/auth/accept-privacy-policy   body: { version }
 */
const acceptVendorPrivacyPolicy = async (req, res) => {
  try {
    const vendorId = req.user?.id || req.user?._id;
    const policy = await VendorPrivacyPolicy.findOne().select('version').lean();
    await Vendor.updateOne({ _id: vendorId }, {
      $set: {
        'privacyPolicyAcceptance.version': policy?.version || Number(req.body.version) || 1,
        'privacyPolicyAcceptance.acceptedAt': new Date()
      }
    });
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Error recording privacy policy acceptance:', error);
    res.status(500).json({ success: false, message: 'Failed to record acceptance' });
  }
};

module.exports = { getVendorPrivacyPolicy, acceptVendorPrivacyPolicy };
