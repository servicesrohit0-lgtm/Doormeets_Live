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

/** the services a partner can see follow their professions (the same rule the old signup used) */
const catalogFor = async (professions) => {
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
  return { categories, subCategories, brands };
};

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const VOTER_REGEX = /^[A-Z]{3}[0-9]{7}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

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
        experienceProof: v.experienceProof || '',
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

    const { categories, subCategories, brands } = await catalogFor(professions);

    v.professions = professionIds;
    v.categories = categories;
    v.service = categories;
    v.subCategories = subCategories;
    v.brands = brands;
    v.workType = req.body.workType;
    v.experienceRange = exp.value;
    v.experience = exp.years;
    v.workDescription = clean(req.body.workDescription).slice(0, 1000);
    if (req.body.experienceProof && String(req.body.experienceProof).startsWith('data:')) v.experienceProof = await toUrl(req.body.experienceProof, 'vendors/documents');
    else if (req.body.experienceProof === '') v.experienceProof = null;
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

/**
 * The whole partner registration in ONE request, sent from the last page. Nothing is saved before this:
 * every check and every file upload happens first, and the partner account is created only if all of it works,
 * so a partner can never be left half registered.
 * POST /api/vendors/auth/register-partner   (public: the phone proof is the verificationToken)
 */
const registerPartner = async (req, res) => {
  const fail = (status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
  try {
    const { verifyVerificationToken, generateTokenPair } = require('../../utils/tokenService');
    const { USER_ROLES, VENDOR_STATUS } = require('../../utils/constants');
    const b = req.body || {};

    // 1. the phone must be the one that passed the OTP
    const phone = b.verificationToken ? verifyVerificationToken(b.verificationToken) : null;
    if (!phone) return fail(400, 'Your mobile verification has expired. Please verify your number again.', { code: 'VERIFICATION_EXPIRED' });

    const Worker = require('../../models/Worker');
    const [existing, existingWorker] = await Promise.all([
      Vendor.findOne({ phone }).select('_id isDeleted'),
      Worker.findOne({ phone, isDeleted: { $ne: true } }).select('_id')
    ]);
    if (existing && existing.isDeleted) {
      return fail(409, 'This mobile number belonged to an account that was deleted, so it cannot be registered again. Please contact Doormeets support.', { code: 'ACCOUNT_DELETED' });
    }
    if (existing || existingWorker) {
      return fail(409, 'This mobile number is already registered. Please login instead.', { code: 'ALREADY_REGISTERED', isPhoneConflict: true });
    }

    // 2. every page, checked again here (the browser is never trusted)
    const name = clean(b.name);
    if (!/^[a-zA-Z\s]{2,}$/.test(name)) return fail(400, 'Please enter your name (letters only).', { page: 3 });
    const gstin = clean(b.gstin).toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) return fail(400, 'Please enter a valid 15-character GST number.', { page: 3 });

    const cz = await checkCityZones(b.cityId, b.zoneIds);
    if (cz.error) return fail(400, cz.error, { page: 2 });

    const professionIds = Array.isArray(b.professionIds) ? [...new Set(b.professionIds.map(String))].filter(isId) : [];
    if (professionIds.length === 0) return fail(400, 'Please select at least one profession.', { page: 4 });
    if (!WORK_TYPES.some(w => w.value === b.workType)) return fail(400, 'Please choose whether you work as a team or individually.', { page: 4 });
    const exp = EXPERIENCE_OPTIONS.find(o => o.value === b.experienceRange);
    if (!exp) return fail(400, 'Please select your work experience.', { page: 4 });
    const professions = await Profession.find({ _id: { $in: professionIds }, status: 'active' });
    if (professions.length !== professionIds.length) return fail(400, 'One of the selected professions is not available.', { page: 4 });

    const a = b.address || {};
    const lat = Number(a.lat);
    const lng = Number(a.lng);
    if (!clean(a.fullAddress) || a.lat === undefined || a.lat === null || a.lat === '' || a.lng === undefined || a.lng === null || a.lng === '' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return fail(400, 'Please set your address and drop the pin on the map.', { page: 5 });
    }
    if (a.pincode && !/^\d{6}$/.test(String(a.pincode))) return fail(400, 'Pincode must be 6 digits.', { page: 5 });

    if (!b.profilePhoto) return fail(400, 'Please upload your profile photo.', { page: 6 });
    const idProofType = b.idProofType === 'voter' ? 'voter' : 'aadhar';
    let aadhar = null;
    let voterId = null;
    if (idProofType === 'aadhar') {
      const an = clean(b.aadharNumber);
      const aname = clean(b.aadharName).replace(/[^a-zA-Z\s]/g, '').trim();
      if (!/^[a-zA-Z\s]{2,}$/.test(aname)) return fail(400, 'Please enter the name as on the Aadhaar card.', { page: 6 });
      if (!/^\d{12}$/.test(an) || /^(\d)\1{11}$/.test(an)) return fail(400, 'Please enter a valid 12-digit Aadhaar number.', { page: 6 });
      if (!b.aadharFront || !b.aadharBack) return fail(400, 'Please upload both sides of your Aadhaar card.', { page: 6 });
      aadhar = { name: aname, number: an };
    } else {
      const vn = clean(b.voterNumber).toUpperCase();
      if (!VOTER_REGEX.test(vn)) return fail(400, 'Voter ID number must look like ABC1234567.', { page: 6 });
      if (!b.voterFront) return fail(400, 'Please upload the front of your Voter ID card.', { page: 6 });
      voterId = { number: vn };
    }
    const pan = clean(b.panNumber).toUpperCase();
    if (!PAN_REGEX.test(pan)) return fail(400, 'PAN number must look like ABCDE1234F.', { page: 6 });
    if (!b.panDoc) return fail(400, 'Please upload your PAN card.', { page: 6 });

    let bank = null;
    if (b.bank && typeof b.bank === 'object') {
      const k = {
        accountHolderName: clean(b.bank.accountHolderName),
        accountNumber: clean(b.bank.accountNumber).replace(/\s/g, ''),
        ifsc: clean(b.bank.ifsc).toUpperCase(),
        bankName: clean(b.bank.bankName),
        upiId: clean(b.bank.upiId)
      };
      const hasAccount = k.accountNumber || k.ifsc || k.accountHolderName || k.bankName;
      if (hasAccount) {
        if (!k.accountHolderName) return fail(400, 'Please enter the account holder name.', { page: 6 });
        if (!/^[0-9]{9,18}$/.test(k.accountNumber)) return fail(400, 'Account number must be 9 to 18 digits.', { page: 6 });
        if (!IFSC_REGEX.test(k.ifsc)) return fail(400, 'Please enter a valid IFSC code (like SBIN0001234).', { page: 6 });
      }
      if (k.upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(k.upiId)) return fail(400, 'Please enter a valid UPI ID (like name@bank).', { page: 6 });
      if (Object.values(k).some(Boolean)) bank = k;
    }

    if (b.consent !== true) return fail(400, 'Please tick the declaration to submit.', { page: 7 });

    // 3. the referral code
    let referredByShopOwner = null;
    let referredByVendor = null;
    if (clean(b.referralCode)) {
      const code = clean(b.referralCode).toUpperCase();
      const ShopOwner = require('../../models/ShopOwner');
      const shop = await ShopOwner.findOne({ referralCode: code });
      if (shop) referredByShopOwner = shop._id;
      else {
        const referrer = await Vendor.findOne({ referralCode: code });
        if (!referrer) return fail(400, 'Invalid referral code.', { page: 3 });
        referredByVendor = referrer._id;
      }
    }

    // 4. the files: all uploaded now, before the account exists. If one fails nothing is created.
    let urls;
    try {
      const up = (v, folder) => toUrl(v, folder);
      const [profilePhoto, aadharFront, aadharBack, voterFront, voterBack, panDoc, policeDoc, gstCertificate, experienceProof] = await Promise.all([
        up(b.profilePhoto, 'vendors/profiles'),
        idProofType === 'aadhar' ? up(b.aadharFront, 'vendors/documents') : null,
        idProofType === 'aadhar' ? up(b.aadharBack, 'vendors/documents') : null,
        idProofType === 'voter' ? up(b.voterFront, 'vendors/documents') : null,
        idProofType === 'voter' && b.voterBack ? up(b.voterBack, 'vendors/documents') : null,
        up(b.panDoc, 'vendors/documents'),
        b.policeDoc ? up(b.policeDoc, 'vendors/police_verification') : null,
        b.gstCertificate ? up(b.gstCertificate, 'vendors/documents') : null,
        b.experienceProof ? up(b.experienceProof, 'vendors/documents') : null
      ]);
      urls = { profilePhoto, aadharFront, aadharBack, voterFront, voterBack, panDoc, policeDoc, gstCertificate, experienceProof };
    } catch (uploadError) {
      console.error('Partner registration upload error:', uploadError);
      return fail(502, uploadError.message || 'Could not upload your documents. Please try again.', { page: 6 });
    }

    // 5. the same set-up the older registration did
    const Settings = require('../../models/Settings');
    let policeVerificationDays = 7;
    try {
      const settings = await Settings.findOne({ type: 'global' });
      if (settings && settings.policeVerificationDays) policeVerificationDays = settings.policeVerificationDays;
    } catch (err) { console.error('Error fetching settings for PV days:', err); }
    const pvDueDate = new Date();
    pvDueDate.setDate(pvDueDate.getDate() + policeVerificationDays);

    let referralCode;
    for (let i = 0; i < 20; i += 1) {
      const candidate = `VN-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      if (!(await Vendor.findOne({ referralCode: candidate }).select('_id'))) { referralCode = candidate; break; }
    }
    if (!referralCode) return fail(500, 'Could not create your account. Please try again.');

    const { categories, subCategories, brands } = await catalogFor(professions);
    const consent = await loadConsent();

    // the zone the pin falls in (admin's assignment still decides where they may work: zones are given on approval)
    let zoneId = null;
    try {
      const { findZoneByLocation } = require('../../services/zoneService');
      const matched = await findZoneByLocation(lat, lng);
      zoneId = matched ? matched._id : null;
    } catch (zoneError) { console.error('Zone lookup failed during partner registration:', zoneError.message); }

    // GST: a number alone is only stored; the tax bracket becomes "registered" with the number AND its certificate
    const registeredForGst = !!(gstin && urls.gstCertificate);

    // 6. create the partner, once
    const vendorDoc = {
      name,
      businessName: clean(b.businessName) || null,
      phone,
      professions: professionIds,
      categories,
      service: categories,
      subCategories,
      brands,
      workType: b.workType,
      experienceRange: exp.value,
      experience: exp.years,
      workDescription: clean(b.workDescription).slice(0, 1000),
      experienceProof: urls.experienceProof || null,
      registrationCityId: cz.cityId,
      requestedZoneIds: cz.zoneIds,
      approvalStatus: VENDOR_STATUS.PENDING,
      isActive: true,
      settings: { serviceRange: 15 },
      address: {
        fullAddress: clean(a.fullAddress),
        addressLine1: clean(a.addressLine1),
        landmark: clean(a.landmark),
        city: clean(a.city),
        state: clean(a.state),
        pincode: clean(a.pincode),
        lat,
        lng
      },
      geoLocation: { type: 'Point', coordinates: [lng, lat] },
      zoneId,
      profilePhoto: urls.profilePhoto,
      idProofType,
      ...(aadhar ? { aadhar: { ...aadhar, document: urls.aadharFront, backDocument: urls.aadharBack } } : {}),
      ...(voterId ? { voterId: { ...voterId, document: urls.voterFront, backDocument: urls.voterBack || undefined } } : {}),
      pan: { number: pan, document: urls.panDoc },
      gstin: gstin || null,
      gstCertificate: urls.gstCertificate || null,
      vendorType: registeredForGst ? 'registered' : 'unregistered',
      ...(bank ? { bankDetails: bank } : {}),
      // a police paper uploaded now goes to admin for review; without one the Doormeets team arranges it
      policeVerification: urls.policeDoc
        ? { status: 'submitted', documentUrl: urls.policeDoc, submittedAt: new Date(), dueDate: pvDueDate, method: 'self', isGracePeriodActive: true }
        : { status: 'pending', dueDate: pvDueDate, method: 'admin', isGracePeriodActive: true },
      referralCode,
      referredByShopOwner,
      referredByVendor,
      registration: { completedAt: new Date(), consentAcceptedAt: new Date(), consentVersion: consent.version }
    };

    const loginSessionId = Date.now().toString();
    let vendor;
    try {
      vendor = await Vendor.create({ ...vendorDoc, loginSessionId });
    } catch (createError) {
      // two submits at the same moment: the second one lands here, the first one already created the account
      if (createError && createError.code === 11000) {
        return fail(409, 'This mobile number is already registered. Please login instead.', { code: 'ALREADY_REGISTERED', isPhoneConflict: true });
      }
      throw createError;
    }

    (async () => {
      try {
        const { createNotification } = require('../notificationControllers/notificationController');
        const Admin = require('../../models/Admin');
        const admins = await Admin.find({ role: { $in: ['SUPER_ADMIN', 'super_admin', 'ZONE_ADMIN', 'zone_admin', 'CITY_ADMIN', 'city_admin'] } });
        await Promise.all(admins.map(admin => createNotification({
          type: 'new_vendor_registration',
          title: 'New partner registration',
          message: `${vendor.name} (${vendor.phone}) has completed the partner registration and is waiting for approval.`,
          relatedId: vendor._id,
          relatedType: 'vendor',
          adminId: admin._id
        })));
        const { getIO } = require('../../sockets');
        const io = getIO();
        if (io) io.to('all_admins').emit('new_vendor_registered', { vendorId: vendor._id, name: vendor.name, phone: vendor.phone, businessName: vendor.businessName, createdAt: vendor.createdAt });
      } catch (e) {
        console.error('Non-blocking admin notification error:', e);
      }
    })();

    // the registration is finished: close this person's "in progress" row (admin no longer lists them as stuck)
    require('../../models/PartnerRegistrationProgress').updateOne(
      { phone },
      { $set: { completedAt: new Date(), vendorId: vendor._id, currentStep: 7, name: vendor.name, lastActiveAt: new Date() }, $max: { furthestStep: 7 } },
      { upsert: true }
    ).catch((e) => console.error('Could not close the registration progress row:', e.message));

    const tokens = generateTokenPair({ userId: vendor._id, role: USER_ROLES.VENDOR, loginSessionId });
    res.status(201).json({
      success: true,
      message: 'Your application has been submitted for review.',
      vendor: {
        id: vendor._id,
        name: vendor.name,
        phone: vendor.phone,
        approvalStatus: vendor.approvalStatus,
        isSubscriptionActive: vendor.isSubscriptionActive,
        subscription: vendor.subscription,
        referralCode: vendor.referralCode
      },
      ...tokens
    });
  } catch (error) {
    console.error('Partner registration error:', error);
    res.status(500).json({ success: false, message: 'Could not complete your registration. Please try again.' });
  }
};

module.exports = { getProgress, saveCity, saveWork, saveExtras, submit, stepState, registerPartner };
