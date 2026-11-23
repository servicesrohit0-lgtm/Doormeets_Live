const PartnerRegistrationConfig = require('../../models/PartnerRegistrationConfig');
const { DEFAULT_CONSENT_TITLE, DEFAULT_CONSENT_TEXT } = require('../../utils/partnerRegistration');

/** GET /api/admin/partner-registration */
const getConfig = async (req, res) => {
  try {
    const cfg = await PartnerRegistrationConfig.findOne().lean();
    res.status(200).json({
      success: true,
      data: {
        consentTitle: cfg?.consentTitle || '',
        consentText: cfg?.consentText || '',
        version: cfg?.version || 1,
        defaults: { consentTitle: DEFAULT_CONSENT_TITLE, consentText: DEFAULT_CONSENT_TEXT }
      }
    });
  } catch (error) {
    console.error('Error loading partner registration config:', error);
    res.status(500).json({ success: false, message: 'Failed to load partner registration settings' });
  }
};

/** PUT /api/admin/partner-registration   body: { consentTitle, consentText } */
const saveConfig = async (req, res) => {
  try {
    const consentTitle = String(req.body.consentTitle || '').trim().slice(0, 120);
    const consentText = String(req.body.consentText || '').trim().slice(0, 8000);
    let cfg = await PartnerRegistrationConfig.findOne();
    if (!cfg) cfg = new PartnerRegistrationConfig();
    // a new version only when the wording really changed
    if (cfg.consentTitle !== consentTitle || cfg.consentText !== consentText) {
      cfg.version = cfg.isNew ? 1 : (cfg.version || 1) + 1;
    }
    cfg.consentTitle = consentTitle;
    cfg.consentText = consentText;
    cfg.updatedBy = req.user?.id || req.user?._id || null;
    await cfg.save();
    res.status(200).json({ success: true, message: 'Saved', data: { consentTitle, consentText, version: cfg.version } });
  } catch (error) {
    console.error('Error saving partner registration config:', error);
    res.status(500).json({ success: false, message: 'Failed to save partner registration settings' });
  }
};

module.exports = { getConfig, saveConfig };
