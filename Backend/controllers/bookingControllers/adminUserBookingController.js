const mongoose = require('mongoose');
const User = require('../../models/User');
const { createBooking } = require('./userBookingController');
const { createBookingGroup } = require('./bookingGroupController');

const toCoord = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

const generateUniqueReferralCode = async () => {
  for (let i = 0; i < 10; i += 1) {
    const code = `DM-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    if (!(await User.exists({ referralCode: code }))) return code;
  }
  return undefined; // sparse unique index: leaving it unset is safe, never a duplicate
};

const sanitizeUserName =(value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60);

const toSavedAddress = (address, isDefault = false) => ({
  type: address.type || 'home',
  addressLine1: String(address.addressLine1 || '').trim(),
  addressLine2: String(address.addressLine2 || '').trim(),
  city: String(address.city || '').trim(),
  state: String(address.state || '').trim(),
  pincode: String(address.pincode || '').trim(),
  landmark: String(address.landmark || '').trim(),
  lat: address.lat,
  lng: address.lng,
  isDefault
});

const addressFingerprint = (address) => [
  address?.addressLine1,
  address?.addressLine2,
  address?.city,
  address?.state,
  address?.pincode
].map((value) => String(value || '').trim().toLowerCase()).join('|');

/**
 * Admin self-booking creation for an arbitrary user (by phone + name).
 *
 * Flow:
 * - Admin provides `userName` + `userPhone` + same payload as user booking creation.
 * - We locate the user (or create one), impersonate it by overriding `req.user.id`,
 *   and call the existing `createBooking` controller.
 * - We force COD cash path (no online) and enable admin OTP bypass.
 */
/**
 * Resolves (or creates) the customer this admin booking is for and impersonates them on `req`,
 * so the ordinary user booking controllers can run untouched.
 *
 * Returns false when it has already answered the request with an error.
 * Shared by the single-category and multi-category admin entry points below — the customer
 * lookup, the COD/no-OTP rules and the "never pin a vendor from admin checkout" rule must be
 * identical for both, and duplicating them is how they would drift apart.
 */
const prepareAdminSelfBooking = async (req, res, { allowDirectVendor = false } = {}) => {
  const rawPhone = String(req.body.userPhone || '').replace(/\D/g, '');
  const userPhone = rawPhone.slice(-10);
  if (!userPhone || userPhone.length !== 10) {
    res.status(400).json({ success: false, message: 'Valid 10-digit userPhone is required' });
    return false;
  }

  const userName = sanitizeUserName(req.body.userName || req.body.contactDetails?.name);
  if (userName.length < 2) {
    res.status(400).json({ success: false, message: 'Valid user name is required' });
    return false;
  }

  if (req.body.address) {
    const lat = toCoord(req.body.address.lat);
    const lng = toCoord(req.body.address.lng);
    if (lat == null || lng == null) {
      res.status(400).json({
        success: false,
        message: 'Map location (lat/lng) is required so nearby vendors can be found'
      });
      return false;
    }
    req.body.address.lat = lat;
    req.body.address.lng = lng;
  }

  const phones = [userPhone, `+91${userPhone}`, `91${userPhone}`];
  let user = await User.findOne({
    phone: { $in: phones },
    isDeleted: { $ne: true }
  }).select('_id name phone addresses referralCode');

  let userWasCreated = false;
  if (!user) {
    try {
      user = await User.create({
        name: userName,
        phone: userPhone,
        isPhoneVerified: true,
        isActive: true,
        role: 'user',
        // Same DM-XXXXXX referral code a self-registered customer gets, so their Refer & Earn
        // screen works the first time they log in with this number.
        referralCode: await generateUniqueReferralCode(),
        addresses: req.body.address ? [toSavedAddress(req.body.address, true)] : []
      });
      userWasCreated = true;
    } catch (createErr) {
      if (createErr?.code === 11000) {
        user = await User.findOne({
          phone: { $in: phones },
          isDeleted: { $ne: true }
        }).select('_id name phone addresses referralCode');
      }
      if (!user) {
        console.error('adminCreateSelfBooking create user error:', createErr);
        res.status(500).json({ success: false, message: 'Failed to create user for this phone' });
        return false;
      }
    }
  }

  // The address selected by the admin belongs to the customer's profile too, not only to the
  // booking. This lets an existing customer see and reuse it when they later log in to the app.
  // Do not add another copy when the same normalized address is booked again.
  if (!userWasCreated) {
    let userChanged = false;
    // Only fill a missing name. An existing customer's own registered name must not be
    // overwritten because the admin typed it differently while taking a phone order.
    if (!String(user.name || '').trim()) {
      user.name = userName;
      userChanged = true;
    }
    // Customers who were created by an earlier admin booking have no referral code yet.
    if (!user.referralCode) {
      user.referralCode = await generateUniqueReferralCode();
      userChanged = true;
    }

    if (req.body.address) {
      const existingAddresses = Array.isArray(user.addresses) ? user.addresses : [];
      const bookingAddressKey = addressFingerprint(req.body.address);
      const alreadySaved = existingAddresses.some((address) => addressFingerprint(address) === bookingAddressKey);
      if (!alreadySaved) {
        const hasDefault = existingAddresses.some((address) => address.isDefault);
        user.addresses.push(toSavedAddress(req.body.address, !hasDefault));
        userChanged = true;
      }
    }

    if (userChanged) await user.save();
  }

  // Impersonate the user for the existing booking creation logic.
  req.user = req.user || {};
  req.user.id = user._id;
  req.user._id = user._id;

  // Dispatch mode. Default is the same vendor-search path as the user app (broadcast to every
  // eligible vendor in the zone). The admin can instead hand the job to ONE vendor
  // (assignVendorId) — only for a single-category booking, since one vendor has to cover the
  // whole booking. createBooking then validates that vendor (approved, active, serves this zone
  // and these services) before sending the request to them alone.
  const assignVendorId = String(req.body.assignVendorId || '').trim();
  delete req.body.vendorId;
  delete req.body.assignVendorId;
  delete req.body._adminDirectAssign;
  if (assignVendorId) {
    if (!allowDirectVendor) {
      res.status(400).json({
        success: false,
        message: 'Assigning one vendor works for single-category bookings only. Broadcast this multi-category booking instead.'
      });
      return false;
    }
    if (!mongoose.Types.ObjectId.isValid(assignVendorId)) {
      res.status(400).json({ success: false, message: 'Invalid vendor selected.' });
      return false;
    }
    req.body.vendorId = assignVendorId;
    req.body._adminDirectAssign = true;
  }

  // Admin self-booking rules.
  req.body.adminNoOtp = true;
  req.body.userPhone = userPhone;
  req.body.userName = userName;
  req.body.paymentMethod = 'pay_at_home';
  // Do not silently spend the customer's wallet / loyalty while admin books for them.
  req.body.applyWallet = false;
  req.body.redeemLoyaltyPoints = false;
  req.body.contactDetails = {
    name: userName,
    phone: user.phone || userPhone
  };

  return true;
};

/**
 * GET /admin/bookings/lookup-customer?phone=XXXXXXXXXX
 *
 * Read-only: tells the Create Booking form whether a customer already owns this mobile number
 * and, if so, returns the profile fields and saved addresses it should pre-fill. Uses the same
 * phone normalisation and match as prepareAdminSelfBooking so the customer found here is exactly
 * the one the booking will be attached to (no duplicate account is ever created for them).
 */
exports.lookupCustomerByPhone = async (req, res) => {
  try {
    const userPhone = String(req.query.phone || '').replace(/\D/g, '').slice(-10);
    if (userPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'Valid 10-digit phone is required' });
    }

    const user = await User.findOne({
      phone: { $in: [userPhone, `+91${userPhone}`, `91${userPhone}`] },
      isDeleted: { $ne: true }
    }).select('name phone email isActive addresses wallet.penalty crm.ivrAgentId').populate('crm.ivrAgentId', 'name number isActive');

    if (!user) {
      return res.status(200).json({ success: true, found: false });
    }

    // Can THIS admin ring the customer? Only a customer in their scope (a zone admin with their own IVR
    // line: only the users assigned to it), and only when an active IVR number is assigned to them.
    let call = { allowed: false, agent: null };
    try {
      const { getCityOnlyFilter } = require('../../utils/adminFilterHelper');
      const scope = await getCityOnlyFilter(req.user);
      const inScope = Object.keys(scope).length === 0 || !!(await User.exists({ $and: [{ _id: user._id }, scope] }));
      const agent = user.crm?.ivrAgentId;
      call = {
        allowed: inScope && !!agent && agent.isActive !== false,
        agent: inScope && agent ? { _id: agent._id, name: agent.name, number: agent.number } : null
      };
    } catch (scopeErr) {
      console.error('lookupCustomerByPhone call-scope error:', scopeErr.message);
    }

    const addresses = (user.addresses || []).map((a) => ({
      _id: a._id,
      type: a.type || 'home',
      addressLine1: a.addressLine1 || '',
      addressLine2: a.addressLine2 || '',
      city: a.city || '',
      state: a.state || '',
      pincode: a.pincode || '',
      landmark: a.landmark || '',
      lat: toCoord(a.lat),
      lng: toCoord(a.lng),
      isDefault: !!a.isDefault
    }));

    return res.status(200).json({
      success: true,
      found: true,
      customer: {
        _id: user._id,
        name: user.name,
        phone: user.phone,
        email: user.email || '',
        isActive: user.isActive !== false,
        // Pending admin-imposed penalty: it is added to this customer's next booking.
        penalty: Math.max(0, Number(user.wallet?.penalty) || 0),
        call,
        addresses
      }
    });
  } catch (err) {
    console.error('lookupCustomerByPhone error:', err);
    return res.status(500).json({ success: false, message: 'Failed to look up customer' });
  }
};

exports.adminCreateSelfBookingForUser = async (req, res, next) => {
  try {
    if (!(await prepareAdminSelfBooking(req, res, { allowDirectVendor: true }))) return;
    // Call the existing user booking creation controller.
    return createBooking(req, res, next);
  } catch (err) {
    console.error('adminCreateSelfBookingForUser error:', err);
    return res.status(500).json({ success: false, message: 'Failed to create admin self booking' });
  }
};

/**
 * Multi-category variant: one admin checkout spanning several categories becomes one booking per
 * category, exactly as it does for a customer booking themselves. Identical customer resolution
 * and COD rules as above — only the controller it delegates to differs.
 */
exports.adminCreateSelfBookingGroupForUser = async (req, res, next) => {
  try {
    if (!(await prepareAdminSelfBooking(req, res))) return;
    return createBookingGroup(req, res, next);
  } catch (err) {
    console.error('adminCreateSelfBookingGroupForUser error:', err);
    return res.status(500).json({ success: false, message: 'Failed to create admin self bookings' });
  }
};

/**
 * GET /admin/bookings/eligible-vendors?serviceId=&lat=&lng=&brandName=&isConsultation=
 *
 * Vendors the admin can hand ONE booking to: the same zone + category + sub-category rules the
 * broadcast uses (vendorMatchService), approved and active. Online/offline is reported rather
 * than filtered, and so is "already on a job with nobody free to take another" — the vendor app
 * refuses to accept a second job in that state, so the admin should see it before choosing them.
 */
exports.listEligibleVendorsForBooking = async (req, res) => {
  try {
    const { serviceId, brandName } = req.query;
    const lat = toCoord(req.query.lat);
    const lng = toCoord(req.query.lng);
    if (!serviceId || !mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ success: false, message: 'serviceId is required' });
    }
    if (lat == null || lng == null) {
      return res.status(400).json({ success: false, message: 'Address map location (lat/lng) is required' });
    }

    const Service = require('../../models/Service');
    const Category = require('../../models/Category');
    const Vendor = require('../../models/Vendor');
    const Booking = require('../../models/Booking');
    const Worker = require('../../models/Worker');
    const { findZoneByLocation } = require('../../services/zoneService');
    const { findQualifiedVendorIds } = require('../../services/vendorMatchService');
    const { VENDOR_STATUS } = require('../../utils/constants');

    const service = await Service.findById(serviceId).select('categoryId subCategoryId category serviceType').lean();
    if (!service) return res.status(404).json({ success: false, message: 'Service not found' });

    const zone = await findZoneByLocation(lat, lng);
    if (!zone) {
      return res.status(200).json({ success: true, zone: null, vendors: [], message: 'This address is outside every service zone.' });
    }

    const category = service.categoryId
      ? await Category.findById(service.categoryId).select('title minWalletBalance').lean()
      : null;

    const ids = await findQualifiedVendorIds({
      service,
      category,
      categoryTitle: category ? category.title : service.category,
      zone,
      brandName: brandName || undefined,
      isConsultation: req.query.isConsultation === 'true'
    });
    if (ids.length === 0) {
      return res.status(200).json({ success: true, zone: { _id: zone._id, name: zone.name }, vendors: [] });
    }

    const vendors = await Vendor.find({
      _id: { $in: ids },
      isActive: true,
      isDeleted: { $ne: true },
      approvalStatus: VENDOR_STATUS.APPROVED
    }).select('name businessName phone isOnline availability currentLevel profilePhoto isFrozen').lean();

    const vendorIds = vendors.map((v) => v._id);
    const activeStatuses = ['accepted', 'assigned', 'visited', 'in_progress', 'work_done', 'final_settlement', 'confirmed', 'journey_started'];
    const [busySelf, onlineWorkers] = await Promise.all([
      Booking.aggregate([
        { $match: { vendorId: { $in: vendorIds }, isSelfJob: true, status: { $in: activeStatuses }, 'consultantRecommendation.submittedAt': null } },
        { $group: { _id: '$vendorId', n: { $sum: 1 } } }
      ]),
      Worker.aggregate([
        { $match: { vendorId: { $in: vendorIds }, status: 'ONLINE' } },
        { $group: { _id: '$vendorId', n: { $sum: 1 } } }
      ])
    ]);
    const busyMap = new Map(busySelf.map((r) => [String(r._id), r.n]));
    const workerMap = new Map(onlineWorkers.map((r) => [String(r._id), r.n]));

    const rows = vendors.map((v) => {
      const onActiveJob = (busyMap.get(String(v._id)) || 0) > 0;
      const hasFreeHelp = (workerMap.get(String(v._id)) || 0) > 0;
      let warning = null;
      if (v.isFrozen) warning = 'Account frozen';
      else if (!v.isOnline || v.availability === 'OFFLINE') warning = 'Offline';
      else if (onActiveJob && !hasFreeHelp) warning = 'On an active job — cannot accept another';
      return {
        _id: v._id,
        name: v.name,
        businessName: v.businessName || '',
        phone: v.phone || '',
        level: v.currentLevel || null,
        isOnline: !!v.isOnline,
        warning
      };
    }).sort((a, b) => Number(!!a.warning) - Number(!!b.warning) || String(a.name).localeCompare(String(b.name)));

    return res.status(200).json({ success: true, zone: { _id: zone._id, name: zone.name }, vendors: rows });
  } catch (err) {
    console.error('listEligibleVendorsForBooking error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load vendors' });
  }
};
