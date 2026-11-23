const mongoose = require('mongoose');
const Vendor = require('../../models/Vendor');
const City = require('../../models/City');
const Zone = require('../../models/Zone');
const Profession = require('../../models/Profession');
const cloudinaryService = require('../../services/cloudinaryService');
const { loadConsent } = require('../publicControllers/partnerRegistrationController');
const { EXPERIENCE_OPTIONS, WORK_TYPES, GSTIN_REGEX } = require('../../utils/partnerRegistration');

const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** upload a base64 photo/PDF the browser sent; a link already stored is kept as it is */
const toUrl = async (value, folder) => {
  if (!value || typeof value !== 'string') return value || null;
  if (!value.startsWith('data:')) return value;
  const up = await cloudinaryService.uploadFile(value, { folder });
  if (!up.success) throw new Error('Could not upload the file. Please try again.');
  return up.url;
};

/** Which of the seven registration pages are finished (page 1, the phone check, is done once the account exists). */
const stepState = (v) => {
  const hasIdProof = v.idProofType === 'voter'
    ? !!(v.voterId?.number && v.voterId?.document)
    : !!(v.aadhar?.number && v.aadhar?.document && v.aadhar?.backDocument);
  return {
    mobile: true,
    city: !!(v.registrationCityId && (v.requestedZoneIds || []).length > 0),
    basic: !!v.name,
    work: !!((v.professions || []).length > 0 && v.workType && v.experienceRange),
    address: !!(v.address?.fullAddress && v.address?.lat != null && v.address?.lng != null),
    documents: !!(v.profilePhoto && v.pan?.number && v.pan?.document && hasIdProof),
    submitted: !!v.registration?.completedAt
  };
};

/**
 * Everything saved so far, so the registration pages can be refilled and resumed on any device.
 * GET /api/vendors/registration/progress
 */
const getProgress = async (req, res) => {
  try {
    const v = await Vendor.findById(req.user.id).lean();
    if (!v) return res.status(404).json({ success: false, message: 'Vendor not found' });
    const steps = stepState(v);
    // a partner who registered the older way and already sent every document counts as submitted too
    const legacySubmitted = !!(v.profilePhoto && v.aadhar?.number && v.aadhar?.document && v.aadhar?.backDocument
      && v.pan?.number && v.pan?.document && (v.policeVerification?.documentUrl || v.policeVerification?.method === 'admin'));
    res.status(200).json({
      success: true,
      steps,
      documentsSubmitted: steps.submitted || legacySubmitted,
      approvalStatus: v.approvalStatus,
      rejectedReason: v.rejectedReason || '',
      data: {
        name: v.name || '',
        phone: v.phone,
        businessName: v.businessName || '',
        referralCode: v.referralCode || '',
        gstin: v.gstin || '',
        gstCertificate: v.gstCertificate || '',
        cityId: v.registrationCityId ? String(v.registrationCityId) : '',
        zoneIds: (v.requestedZoneIds || []).map(String),
        professionIds: (v.professions || []).map(String),
        workType: v.workType || '',
        experienceRange: v.experienceRange || '',
        workDescription: v.workDescription || '',
        address: v.address || {},
        profilePhoto: v.profilePhoto || '',
        idProofType: v.idProofType || 'aadhar',
        aadhar: v.aadhar || {},
        voterId: v.voterId || {},
        pan: v.pan || {},
        policeDocument: v.policeVerification?.documentUrl || '',
        bankDetails: v.bankDetails || {}
      }
    });
  } catch (error) {
    console.error('Registration progress error:', error);
    res.status(500).json({ success: false, message: 'Failed to load your registration' });
  }
};

/** the city and zones a partner asked for must be ones admin opened for registration */
const checkCityZones = async (cityId, zoneIds) => {
  if (!isId(cityId)) return { error: 'Please select your city.' };
  const city = await City.findOne({ _id: cityId, isActive: true }).select('registrationZoneIds').lean();
  if (!city) return { error: 'This city is not available for registration.' };
  const ids = Array.isArray(zoneIds) ? [...new Set(zoneIds.map(String))] : [];
  if (ids.length === 0) return { error: 'Please select at least one zone.' };
  const allowed = new Set((city.registrationZoneIds || []).map(String));
  if (ids.some(z => !allowed.has(z))) return { error: 'One of the selected zones is not available in this city.' };
  const active = await Zone.countDocuments({ _id: { $in: ids }, isActive: true });
  if (active !== ids.length) return { error: 'One of the selected zones is not available.' };
  return { cityId, zoneIds: ids };
};

/** PUT /api/vendors/registration/city   body: { cityId, zoneIds } */
const saveCity = async (req, res) => {
  try {
    const v = await Vendor.findById(req.user.id);
    if (!v) return res.status(404).json({ success: false, message: 'Vendor not found' });
    if (v.approvalStatus === 'approved') return res.status(403).json({ success: false, message: 'Your account is already approved. Please contact support to change your city or zones.' });
    const r = await checkCityZones(req.body.cityId, req.body.zoneIds);
    if (r.error) return res.status(400).json({ success: false, message: r.error });
    v.registrationCityId = r.cityId;
    v.requestedZoneIds = r.zoneIds;
    await v.save();
    res.status(200).json({ success: true, message: 'City saved' });
  } catch (error) {
    console.error('Save registration city error:', error);
    res.status(500).json({ success: false, message: 'Failed to save your city' });
  }
};

/** PUT /api/vendors/registration/work   body: { professionIds, workType, experienceRange, workDescription } */
const saveWork = async (req, res) => {
  try {
    const v = await Vendor.findById(req.user.id);
    if (!v) return res.status(404).json({ success: false, message: 'Vendor not found' });
    if (v.approvalStatus === 'approved') return res.status(403).json({ success: false, message: 'Your account is already approved. Please contact support to change your professions.' });

    const professionIds = Array.isArray(req.body.professionIds) ? [...new Set(req.body.professionIds.map(String))].filter(isId) : [];
    if (professionIds.length === 0) return res.status(400).json({ success: false, message: 'Please select at least one profession.' });
    if (!WORK_TYPES.some(w => w.value === req.body.workType)) return res.status(400).json({ success: false, message: 'Please choose whether you work as a team or individually.' });
    const exp = EXPERIENCE_OPTIONS.find(o => o.value === req.body.experienceRange);
    if (!exp) return res.status(400).json({ success: false, message: 'Please select your work experience.' });

    const professions = await Profession.find({ _id: { $in: professionIds }, status: 'active' });
    if (professions.length !== professionIds.length) return res.status(400).json({ success: false, message: 'One of the selected professions is not available.' });

    // the services a partner can see follow their professions (the same rule the old signup used)
    const catSet = new Set();
    professions.forEach(p => (p.categories || []).forEach(c => catSet.add(c.toString())));
    const categories = [...catSet];
    let subCategories = [];
    let brands = [];
    if (categories.length) {
      const SubCategory = require('../../models/SubCategory');
      const Brand = require('../../models/Brand');
      subCategories = (await SubCategory.find({ categoryId: { $in: categories } }).select('_id')).map(s => s._id.toString());
      brands = (await Brand.find({ $or: [{ categoryIds: { $in: categories } }, { categoryId: { $in: categories } }] }).select('_id')).map(b => b._id.toString());
    }

    v.professions = professionIds;
    v.categories = categories;
    v.service = categories;
    v.subCategories = subCategories;
    v.brands = brands;
    v.workType = req.body.workType;
    v.experienceRange = exp.value;
    v.experience = exp.years;
    v.workDescription = clean(req.body.workDescription).slice(0, 1000);
    await v.save();
    res.status(200).json({ success: true, message: 'Saved' });
  } catch (error) {
    console.error('Save registration work error:', error);
    res.status(500).json({ success: false, message: 'Failed to save your work details' });
  }
};

/**
 * The few document fields the older profile endpoint does not know: Voter ID instead of Aadhaar,
 * and the optional bank details.
 * PUT /api/vendors/registration/extras
 *   body: { idProofType, voterNumber, voterDocument, voterBackDocument, bankDetails }
 */
const saveExtras = async (req, res) => {
  try {
    const v = await Vendor.findById(req.user.id);
    if (!v) return res.status(404).json({ success: false, message: 'Vendor not found' });
    if (v.approvalStatus === 'approved') return res.status(403).json({ success: false, message: 'Your account is already approved. Please contact support to change your documents.' });

    const { idProofType, voterNumber, voterDocument, voterBackDocument, bankDetails } = req.body;

    if (idProofType !== undefined) {
      if (!['aadhar', 'voter'].includes(idProofType)) return res.status(400).json({ success: false, message: 'Please choose Aadhaar or Voter ID.' });
      v.idProofType = idProofType;
    }

    if (voterNumber !== undefined || voterDocument || voterBackDocument) {
      const num = clean(voterNumber).toUpperCase();
      if (voterNumber !== undefined && num && !/^[A-Z]{3}[0-9]{7}$/.test(num)) {
        return res.status(400).json({ success: false, message: 'Voter ID number must look like ABC1234567.' });
      }
      v.voterId = v.voterId || {};
      if (voterNumber !== undefined) v.voterId.number = num;
      if (voterDocument) v.voterId.document = await toUrl(voterDocument, 'vendors/documents');
      if (voterBackDocument) v.voterId.backDocument = await toUrl(voterBackDocument, 'vendors/documents');
    }

    if (bankDetails && typeof bankDetails === 'object') {
      const b = {
        accountHolderName: clean(bankDetails.accountHolderName),
        accountNumber: clean(bankDetails.accountNumber).replace(/\s/g, ''),
        ifsc: clean(bankDetails.ifsc).toUpperCase(),
        bankName: clean(bankDetails.bankName),
        upiId: clean(bankDetails.upiId)
      };
      // bank details are optional, but a half-filled account can never be paid: all or nothing
      const hasAccount = b.accountNumber || b.ifsc || b.accountHolderName || b.bankName;
      if (hasAccount) {
        if (!b.accountHolderName) return res.status(400).json({ success: false, message: 'Please enter the account holder name.' });
        if (!/^[0-9]{9,18}$/.test(b.accountNumber)) return res.status(400).json({ success: false, message: 'Account number must be 9 to 18 digits.' });
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc)) return res.status(400).json({ success: false, message: 'Please enter a valid IFSC code (like SBIN0001234).' });
      }
      if (b.upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(b.upiId)) return res.status(400).json({ success: false, message: 'Please enter a valid UPI ID (like name@bank).' });
      v.bankDetails = b;
    }

    await v.save();
    res.status(200).json({ success: true, message: 'Saved' });
  } catch (error) {
    console.error('Save registration extras error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to save your documents' });
  }
};

/**
 * The last page: every page must be finished and the declaration ticked.
 * POST /api/vendors/registration/submit   body: { consent: true }
 */
const submit = async (req, res) => {
  try {
    const v = await Vendor.findById(req.user.id);
    if (!v) return res.status(404).json({ success: false, message: 'Vendor not found' });
    if (v.approvalStatus === 'approved') return res.status(400).json({ success: false, message: 'Your account is already approved.' });

    const s = stepState(v);
    const pending = [];
    if (!s.city) pending.push('City selection');
    if (!s.work) pending.push('Profession');
    if (!s.address) pending.push('Address');
    if (!s.documents) pending.push('Documents');
    if (pending.length) {
      return res.status(400).json({ success: false, message: `Please complete: ${pending.join(', ')}.`, pending });
    }
    if (req.body.consent !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the declaration to submit.' });
    }
    if (v.gstin && !GSTIN_REGEX.test(v.gstin)) {
      return res.status(400).json({ success: false, message: 'The GST number is not valid. Please correct it.' });
    }

    const consent = await loadConsent();
    v.registration = { completedAt: new Date(), consentAcceptedAt: new Date(), consentVersion: consent.version };
    // a partner who sends back a rejected application is under review again
    if (v.approvalStatus === 'rejected') v.approvalStatus = 'pending';
    // no police paper uploaded: the Doormeets team arranges it (the same fallback the old form had)
    if (!v.policeVerification?.documentUrl) v.set('policeVerification.method', 'admin');
    await v.save();

    (async () => {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        const Admin = require('../../models/Admin');
        const admins = await Admin.find({ role: { $in: ['SUPER_ADMIN', 'super_admin', 'ZONE_ADMIN', 'zone_admin', 'CITY_ADMIN', 'city_admin'] } });
        await Promise.all(admins.map(admin => createNotification({
          type: 'new_vendor_registration',
          title: 'Partner registration submitted',
          message: `${v.name} (${v.phone}) has completed the partner registration and is waiting for approval.`,
          relatedId: v._id,
          relatedType: 'vendor',
          adminId: admin._id
        })));
      } catch (e) {
        console.error('Non-blocking admin notification error:', e);
      }
    })();

    res.status(200).json({ success: true, message: 'Your application has been submitted for review.' });
  } catch (error) {
    console.error('Submit registration error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit your registration' });
  }
};

module.exports = { getProgress, saveCity, saveWork, saveExtras, submit, stepState };
