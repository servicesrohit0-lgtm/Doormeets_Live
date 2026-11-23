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

module.exports = { getPartnerRegistration, loadConsent };
