const VendorPrivacyPolicy = require('../../models/VendorPrivacyPolicy');

const getPolicy = async (req, res) => {
  try {
    const policy = await VendorPrivacyPolicy.findOne().lean();
    res.status(200).json({ success: true, data: policy });
  } catch (error) {
    console.error('Error fetching vendor privacy policy:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch privacy policy' });
  }
};

// Single document, upserted; version bumps when the wording changes.
const savePolicy = async (req, res) => {
  try {
    const { title, content, isActive } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ success: false, message: 'Privacy policy content is required' });
    }

    const existing = await VendorPrivacyPolicy.findOne();
    const data = {
      title: (title || 'Privacy Policy').trim(),
      content: String(content),
      isActive: isActive !== false,
      updatedBy: req.user?.id || req.user?._id || null
    };

    let policy;
    if (existing) {
      const contentChanged = existing.content !== data.content || existing.title !== data.title;
      Object.assign(existing, data);
      if (contentChanged) existing.version = (existing.version || 1) + 1;
      policy = await existing.save();
    } else {
      policy = await VendorPrivacyPolicy.create(data);
    }
    res.status(200).json({ success: true, message: 'Privacy policy saved', data: policy });
  } catch (error) {
    console.error('Error saving vendor privacy policy:', error);
    res.status(500).json({ success: false, message: 'Failed to save privacy policy' });
  }
};

module.exports = { getPolicy, savePolicy };
