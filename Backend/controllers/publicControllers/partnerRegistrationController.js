const City = require('../../models/City');
const PartnerRegistrationConfig = require('../../models/PartnerRegistrationConfig');
const { EXPERIENCE_OPTIONS, WORK_TYPES, DEFAULT_CONSENT_TITLE, DEFAULT_CONSENT_TEXT } = require('../../utils/partnerRegistration');

/** the wording shown on the last page: admin's, or the default until admin writes one */
const loadConsent = async () => {
  const cfg = await PartnerRegistrationConfig.findOne().lean();
  return {
    title: (cfg?.consentTitle || '').trim() || DEFAULT_CONSENT_TITLE,
    text: (cfg?.consentText || '').trim() || DEFAULT_CONSENT_TEXT,
    version: cfg?.version || 1
  };
};

/**
 * Everything the registration pages need before the partner has an account:
 * the cities admin opened for registration (with the zones to pick from), the fixed choices, and the
 * wording of the final declaration.
 * GET /api/public/partner-registration
 */
const getPartnerRegistration = async (req, res) => {
  try {
    const cities = await City.find({ isActive: true })
      .sort({ displayOrder: 1, name: 1 })
      .select('name state registrationZoneIds')
      .populate({ path: 'registrationZoneIds', select: 'name isActive', match: { isActive: true } })
      .lean();

    res.status(200).json({
      success: true,
      cities: cities
        .map(c => ({
          _id: c._id,
          name: c.name,
          state: c.state || '',
          zones: (c.registrationZoneIds || []).filter(Boolean).map(z => ({ _id: z._id, name: z.name }))
        }))
        // a city with no zone to pick is not open for registration yet
        .filter(c => c.zones.length > 0),
      experienceOptions: EXPERIENCE_OPTIONS.map(({ value, label }) => ({ value, label })),
      workTypes: WORK_TYPES,
      consent: await loadConsent()
    });
  } catch (error) {
    console.error('Error fetching partner registration config:', error);
    res.status(500).json({ success: false, message: 'Failed to load registration details' });
  }
};

/**
 * A registration page tells us which page the person is on, so admin can see who stopped where.
 * The phone comes from the OTP verification token, never from the request, so nobody can write for a number
 * they have not verified. Failing here must never get in the person's way (the pages ignore the result).
 * POST /api/public/partner-registration/progress   body: { verificationToken, step, name, cityId }
 */
const reportProgress = async (req, res) => {
  try {
    const { verifyVerificationToken } = require('../../utils/tokenService');
    const PartnerRegistrationProgress = require('../../models/PartnerRegistrationProgress');
    const mongoose = require('mongoose');
    const b = req.body || {};
    const phone = b.verificationToken ? verifyVerificationToken(b.verificationToken) : null;
    if (!phone) return res.status(400).json({ success: false, message: 'Verification expired' });
    const step = Math.round(Number(b.step));
    if (!Number.isFinite(step) || step < 1 || step > 7) return res.status(400).json({ success: false, message: 'Invalid step' });

    const set = { currentStep: step, lastActiveAt: new Date() };
    const name = String(b.name || '').replace(/[^a-zA-Z\s]/g, '').trim().slice(0, 80);
    if (name) set.name = name;
    if (b.cityId && mongoose.Types.ObjectId.isValid(String(b.cityId))) set.cityId = b.cityId;

    // a person who already finished keeps their finished record
    const row = await PartnerRegistrationProgress.findOneAndUpdate(
      { phone, completedAt: null },
      { $set: set, $max: { furthestStep: step } },
      { upsert: true, new: true }
    ).catch((err) => { if (err && err.code === 11000) return null; throw err; });
    res.status(200).json({ success: true, step: row ? row.furthestStep : step });
  } catch (error) {
    console.error('Partner registration progress error:', error.message);
    res.status(500).json({ success: false, message: 'Could not save progress' });
  }
};

module.exports = { getPartnerRegistration, loadConsent, reportProgress };
