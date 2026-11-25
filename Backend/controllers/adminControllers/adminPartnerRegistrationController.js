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

const STEP_LABELS = {
  1: 'Mobile verification', 2: 'City selection', 3: 'Basic details', 4: 'Profession',
  5: 'Address', 6: 'Documents', 7: 'Review and submit'
};

/**
 * People who started the partner registration and have not submitted it, with the page they stopped on.
 * GET /api/admin/partner-registration/incomplete?step=&q=&limit=
 */
const listIncomplete = async (req, res) => {
  try {
    const PartnerRegistrationProgress = require('../../models/PartnerRegistrationProgress');
    const Vendor = require('../../models/Vendor');
    const City = require('../../models/City');
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const step = parseInt(req.query.step, 10);
    const q = String(req.query.q || '').trim();

    const rows = await PartnerRegistrationProgress.find({ completedAt: null }).sort({ lastActiveAt: -1 }).limit(1000).lean();
    // someone who has a partner account by now (finished, or registered the older way) is not "stuck"
    const taken = new Set((await Vendor.find({ phone: { $in: rows.map(r => r.phone) } }).select('phone').lean()).map(v => v.phone));
    const open = rows.filter(r => !taken.has(r.phone));

    const byStep = {};
    open.forEach((r) => { byStep[r.currentStep] = (byStep[r.currentStep] || 0) + 1; });

    const cityDocs = await City.find({ _id: { $in: open.map(r => r.cityId).filter(Boolean) } }).select('name').lean();
    const cityName = new Map(cityDocs.map(c => [String(c._id), c.name]));

    const needle = q.toLowerCase();
    const list = open
      .filter(r => (!Number.isFinite(step) || r.currentStep === step)
        && (!needle || r.phone.includes(needle.replace(/\D/g, '') || '\u0000') || (r.name || '').toLowerCase().includes(needle)))
      .slice(0, limit)
      .map(r => ({
        id: r._id,
        phone: r.phone,
        name: r.name || '',
        city: r.cityId ? (cityName.get(String(r.cityId)) || '') : '',
        currentStep: r.currentStep,
        currentLabel: STEP_LABELS[r.currentStep],
        furthestStep: r.furthestStep,
        furthestLabel: STEP_LABELS[r.furthestStep],
        startedAt: r.createdAt,
        lastActiveAt: r.lastActiveAt
      }));

    res.status(200).json({
      success: true,
      total: open.length,
      byStep: Object.keys(STEP_LABELS).map(n => ({ step: Number(n), label: STEP_LABELS[n], count: byStep[n] || 0 })),
      data: list
    });
  } catch (error) {
    console.error('Error listing incomplete partner registrations:', error);
    res.status(500).json({ success: false, message: 'Failed to load incomplete registrations' });
  }
};

module.exports = { getConfig, saveConfig, listIncomplete, STEP_LABELS };
