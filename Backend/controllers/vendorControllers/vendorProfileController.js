const mongoose = require('mongoose');
const Vendor = require('../../models/Vendor');
const { validationResult } = require('express-validator');
const cloudinaryService = require('../../services/cloudinaryService');

/**
 * Get vendor profile
 */
const getProfile = async (req, res) => {
  try {
    const vendorId = req.user.id;

    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';

     if (isWorkerRole) {
      const Worker = require('../../models/Worker');
      const worker = await Worker.findById(vendorId).populate('serviceCategories', 'title').select('-__v');
      if (!worker) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }

      // Operating Zone — the zone(s) admin or the worker's own vendor assigned them (Worker's
      // own zoneId/zoneIds, copied at creation/update time — see vendorWorkerController.js and
      // adminWorkerController.js). Powers the read-only "Operating Zone" settings tile; a worker
      // has no address/business-location of their own to manage, unlike a vendor.
      let operatingZoneName = null;
      let operatingZones = [];
      const workerZoneIds = (worker.zoneIds && worker.zoneIds.length > 0) ? worker.zoneIds : (worker.zoneId ? [worker.zoneId] : []);
      if (workerZoneIds.length > 0) {
        const Zone = require('../../models/Zone');
        const zones = await Zone.find({ _id: { $in: workerZoneIds } }).select('name').lean();
        if (zones.length > 0) {
          operatingZoneName = zones.map(z => z.name).join(', ');
          operatingZones = zones.map(z => ({ id: z._id, name: z.name }));
        }
      }

      return res.status(200).json({
        success: true,
        vendor: {
          _id: worker._id,
          name: worker.name,
          email: worker.email,
          phone: worker.phone,
          profilePhoto: worker.profilePhoto,
          address: worker.address || { addressLine1: 'Address not available' },
          rating: worker.rating || 4.5,
          totalJobs: worker.totalJobs || 0,
          completionRate: worker.completionRate || 100,
          skills: worker.skills || [],
          service: worker.serviceCategories ? worker.serviceCategories.map(c => c.title) : [],
          role: 'worker',
          approvalStatus: 'approved',
          operatingZoneName,
          operatingZones,
          hasPasscode: Boolean(worker.hasPasscode)
        }
      });
    }

    const vendor = await Vendor.findById(vendorId).select('-password -__v');
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    // Use stored rating if available (and > 0), otherwise calculate
    let rating = vendor.rating || 0;

    const Booking = require('../../models/Booking');

    if (rating === 0) {
      const [ratingData] = await Booking.aggregate([
        { $match: { vendorId: new mongoose.Types.ObjectId(vendorId), rating: { $ne: null } } },
        { $group: { _id: null, avgRating: { $avg: '$rating' } } }
      ]);
      rating = ratingData ? ratingData.avgRating : 0;
    }

    const totalJobs = await Booking.countDocuments({ vendorId });
    const completedJobs = await Booking.countDocuments({ vendorId, status: 'completed' });
    const completionRate = totalJobs > 0 ? (completedJobs / totalJobs) * 100 : 0;

    let zoneStatus = { inZone: true, zoneName: 'All Zones (Global)', coordinates: null };
    const targetZones = (vendor.zoneIds && vendor.zoneIds.length > 0) ? vendor.zoneIds : (vendor.zoneId ? [vendor.zoneId] : []);

    if (targetZones.length > 0) {
      const Zone = require('../../models/Zone');
      const vendorZones = await Zone.find({ _id: { $in: targetZones } }).lean();
      if (vendorZones.length > 0) {
        zoneStatus.inZone = true;
        zoneStatus.zoneName = vendorZones.map(z => z.name).join(', ');
        zoneStatus.coordinates = vendorZones[0].coordinates; // Default primary polygon
        zoneStatus.zones = vendorZones.map(z => ({ id: z._id, name: z.name, coordinates: z.coordinates }));
      }
    } else if (vendor.address && vendor.address.lat && vendor.address.lng) {
      const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
      const matchedZone = await findZoneByLocation(parseFloat(vendor.address.lat), parseFloat(vendor.address.lng));
      if (matchedZone) {
        zoneStatus.inZone = true;
        zoneStatus.zoneName = matchedZone.name;
        zoneStatus.coordinates = matchedZone.coordinates;
      } else {
        zoneStatus.inZone = false;
        const nearestZone = await findNearestZone(parseFloat(vendor.address.lat), parseFloat(vendor.address.lng));
        if (nearestZone) {
          zoneStatus.nearestZone = {
            name: nearestZone.name,
            distanceKm: nearestZone.distanceKm
          };
        }
      }
    }

    const rawServices = vendor.service && vendor.service.length > 0 ? vendor.service : (vendor.categories || []);
    const Category = require('../../models/Category');
    const resolvedServices = await Promise.all(rawServices.map(async (item) => {
      if (/^[0-9a-fA-F]{24}$/.test(item)) {
        const cat = await Category.findById(item);
        return cat ? cat.title : item;
      }
      return item;
    }));

    res.status(200).json({
      success: true,
      vendor: {
        id: vendor._id,
        zoneStatus,
        name: vendor.name,
        businessName: vendor.businessName || null,
        email: vendor.email,
        phone: vendor.phone,
        service: resolvedServices,
        skills: vendor.skills || [],
        address: vendor.address || null,
        rating: rating > 0 ? parseFloat(rating.toFixed(1)) : 0,
        totalJobs,
        completionRate,
        approvalStatus: vendor.approvalStatus,
        isPhoneVerified: vendor.isPhoneVerified || false,
        isEmailVerified: vendor.isEmailVerified || false,
        hasPasscode: Boolean(vendor.hasPasscode),
        profilePhoto: vendor.profilePhoto || null,
        aadhar: vendor.aadhar || null,
        pan: vendor.pan || null,
        otherDocuments: vendor.otherDocuments || null,
        gstin: vendor.gstin || null,
        gstCertificate: vendor.gstCertificate || null,
        vendorType: vendor.vendorType || 'unregistered',
        policeVerification: vendor.policeVerification || null,
        isOnline: vendor.isOnline || false,
        isActive: vendor.isActive !== false,
        availability: vendor.availability || 'OFFLINE',
        level: vendor.level || 3,
        currentLevel: vendor.currentLevel || 'L3',
        strikeCount: Array.isArray(vendor.strikes) ? vendor.strikes.length : 0,
        strikes: (vendor.strikes || [])
          .map(strike => ({
            id: strike._id,
            reason: strike.reason || '',
            issuedAt: strike.issuedAt
          }))
          .sort((a, b) => new Date(b.issuedAt) - new Date(a.issuedAt)),
        createdAt: vendor.createdAt,
        updatedAt: vendor.updatedAt
      }
    });
  } catch (error) {
    console.error('Get vendor profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch profile. Please try again.'
    });
  }
};

/**
 * Update vendor profile
 */
const updateProfile = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { name, businessName, email, address, profilePhoto, serviceCategory, skills, aadharNumber, aadharDocument, aadharBackDocument, panNumber, panDocument, serviceRange, policeVerificationMethod, gstin, otherDocument1, otherDocument2, otherDocument3, otherDocument4, isGstRegistered, gstCertificate } = req.body;

    console.log('Update Vendor Profile Body:', JSON.stringify(req.body, null, 2));

    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Handle police verification choice & grace period
    if (policeVerificationMethod) {
      const Settings = require('../../models/Settings');
      let graceDays = 7;
      try {
        const settings = await Settings.findOne({ type: 'global' });
        if (settings && settings.policeVerificationDays) {
          graceDays = settings.policeVerificationDays;
        }
      } catch (err) {
        console.error('Error fetching settings for PV days:', err);
      }

      vendor.policeVerification = vendor.policeVerification || {};
      
      // If method is changed, reset previous document and status to pending
      if (vendor.policeVerification.method !== policeVerificationMethod) {
        vendor.policeVerification.status = 'pending';
      }

      vendor.policeVerification.method = policeVerificationMethod;
      vendor.policeVerification.isGracePeriodActive = true;
      
      // If method is admin, clear any self-uploaded document
      if (policeVerificationMethod === 'admin') {
        vendor.policeVerification.documentUrl = null;
      }
      
      const pvDueDate = new Date();
      pvDueDate.setDate(pvDueDate.getDate() + graceDays);
      vendor.policeVerification.dueDate = pvDueDate;
    }

    if (vendor.approvalStatus === 'rejected') {
      vendor.approvalStatus = 'pending';
    }

    // Once admin has approved the vendor, their whole profile — name, business name, email,
    // photo, service categories, GST info, and the KYC documents below — is locked from further
    // vendor-side edits. From here on only an admin can correct any of it
    // (adminVendorController.updateVendor); the vendor's own screen becomes view-only. Still
    // editable while pending/rejected so the normal signup and reject-then-resubmit flows work.
    const profileLockedForVendor = vendor.approvalStatus === 'approved';

    // Update fields
    if (name && !profileLockedForVendor) vendor.name = name.trim();
    if (businessName !== undefined && !profileLockedForVendor) vendor.businessName = businessName ? businessName.trim() : null;
    if (email !== undefined && !profileLockedForVendor) vendor.email = email ? String(email).trim() : null;
    if (address) {
      if (typeof address === 'string') {
        // If address is coming as string from simple form
        vendor.address = {
          ...vendor.address,
          fullAddress: address
        };
      } else {
        // Address is an object from advanced picker
        vendor.address = {
          fullAddress: address.fullAddress || vendor.address?.fullAddress || '',
          addressLine1: address.addressLine1 || vendor.address?.addressLine1 || '',
          addressLine2: address.addressLine2 || vendor.address?.addressLine2 || '',
          city: address.city || vendor.address?.city || '',
          state: address.state || vendor.address?.state || '',
          pincode: address.pincode || vendor.address?.pincode || '',
          landmark: address.landmark || vendor.address?.landmark || '',
          lat: address.lat !== undefined ? address.lat : vendor.address?.lat,
          lng: address.lng !== undefined ? address.lng : vendor.address?.lng
        };

        // Sync GeoJSON geoLocation for fast geo queries
        if (vendor.address.lat && vendor.address.lng) {
          vendor.geoLocation = {
            type: 'Point',
            coordinates: [vendor.address.lng, vendor.address.lat] // [lng, lat]
          };

          // Derive the zone the vendor's address falls in — but only adopt it when an admin
          // has NOT assigned zones. The admin's zoneIds assignment is the source of truth for
          // where a vendor may work; letting an address change overwrite it allowed a vendor to
          // grant themselves a zone the admin had removed.
          const { findZoneByLocation } = require('../../services/zoneService');
          const matchedZone = await findZoneByLocation(parseFloat(vendor.address.lat), parseFloat(vendor.address.lng));
          const hasAdminAssignment = Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0;
          if (!hasAdminAssignment) {
            vendor.zoneId = matchedZone ? matchedZone._id : null;
          }
        }
      }
    }

    // Update profile photo - upload to Cloudinary if it's a base64 string
    if (profilePhoto !== undefined && !profileLockedForVendor) {
      if (profilePhoto && profilePhoto.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(profilePhoto, { folder: 'vendors/profiles' });
        if (uploadRes.success) {
          vendor.profilePhoto = uploadRes.url;
        }
      } else {
        vendor.profilePhoto = profilePhoto;
      }
    }

    // Handle multiple service categories
    if (serviceCategory !== undefined && !profileLockedForVendor) {
      if (Array.isArray(serviceCategory)) {
        vendor.service = serviceCategory;
        vendor.categories = serviceCategory; // Sync categories field too
      } else if (typeof serviceCategory === 'string') {
        // If string, likely single value or comma separated
        vendor.service = [serviceCategory];
        vendor.categories = [serviceCategory];
      }
    }

    // Handle service range
    if (serviceRange !== undefined) {
      if (!vendor.settings) vendor.settings = {};
      vendor.settings.serviceRange = Number(serviceRange) || 10;
    }

    // Handle skills
    if (skills !== undefined) {
      vendor.skills = Array.isArray(skills) ? skills : [];
    }

    // GSTIN is optional — partners below the registration threshold have none, and an empty
    // string must clear it rather than store "" so the invoice omits the line entirely.
    if (gstin !== undefined && !profileLockedForVendor) {
      vendor.gstin = gstin ? String(gstin).trim().toUpperCase() : null;
    }

    // GST-registered checkbox at registration/profile-edit — sets the vendor's tax bracket
    // (commissionService.getVendorTaxPercents) and, when checked, requires+stores the
    // certificate. Unchecking never happens from this screen once submitted, but is handled
    // defensively anyway (clears vendorType back to 'unregistered').
    if (isGstRegistered !== undefined && !profileLockedForVendor) {
      const registered = isGstRegistered === true || isGstRegistered === 'true';
      vendor.vendorType = registered ? 'registered' : 'unregistered';
      if (!registered) {
        vendor.gstCertificate = null;
      }
    }

    if (gstCertificate && !profileLockedForVendor) {
      let certUrl = gstCertificate;
      if (certUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(certUrl, { folder: 'vendors/documents' });
        if (uploadRes.success) certUrl = uploadRes.url;
      }
      vendor.gstCertificate = certUrl;
    }
    // If aadharDocument/aadharBackDocument exists and is not empty, update it
    if ((aadharDocument || aadharBackDocument || aadharNumber || req.body.aadharName) && !profileLockedForVendor) {
      let aadharUrl = aadharDocument || vendor.aadhar?.document;
      if (aadharUrl && aadharUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(aadharUrl, { folder: 'vendors/documents' });
        if (uploadRes.success) aadharUrl = uploadRes.url;
      }

      let aadharBackUrl = aadharBackDocument || vendor.aadhar?.backDocument;
      if (aadharBackUrl && aadharBackUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(aadharBackUrl, { folder: 'vendors/documents' });
        if (uploadRes.success) aadharBackUrl = uploadRes.url;
      }

      const cleanAadharName = req.body.aadharName !== undefined 
        ? req.body.aadharName.replace(/[^a-zA-Z\s]/g, '').trim() 
        : (vendor.aadhar?.name || '');

      if (vendor.aadhar) {
        if (aadharNumber) vendor.aadhar.number = aadharNumber;
        if (req.body.aadharName !== undefined) vendor.aadhar.name = cleanAadharName;
        if (aadharDocument) vendor.aadhar.document = aadharUrl;
        if (aadharBackDocument) vendor.aadhar.backDocument = aadharBackUrl;
      } else {
        vendor.aadhar = {
          name: cleanAadharName,
          number: aadharNumber || '',
          document: aadharUrl || '',
          backDocument: aadharBackUrl || ''
        };
      }
    }

    // If panDocument exists and is not empty, update it
    if ((panDocument || panNumber) && !profileLockedForVendor) {
      let panUrl = panDocument || vendor.pan?.document;
      if (panUrl && panUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(panUrl, { folder: 'vendors/documents' });
        if (uploadRes.success) panUrl = uploadRes.url;
      }

      if (vendor.pan) {
        if (panNumber) vendor.pan.number = panNumber;
        if (panDocument) vendor.pan.document = panUrl;
      } else {
        vendor.pan = {
          number: panNumber || '',
          document: panUrl || ''
        };
      }
    }

    // 4 generic, optional document slots — same base64-or-URL handling as Aadhar/PAN above.
    // Fully optional: a vendor may leave any/all of these blank at signup and fill them in later
    // from EditProfile, so each slot is only touched when actually provided.
    const otherDocsInput = { doc1: otherDocument1, doc2: otherDocument2, doc3: otherDocument3, doc4: otherDocument4 };
    for (const [slot, value] of Object.entries(otherDocsInput)) {
      if (!value || profileLockedForVendor) continue;
      let docUrl = value;
      if (docUrl.startsWith('data:')) {
        const uploadRes = await cloudinaryService.uploadFile(docUrl, { folder: 'vendors/documents' });
        if (uploadRes.success) docUrl = uploadRes.url;
      }
      vendor.otherDocuments = vendor.otherDocuments || {};
      vendor.otherDocuments[slot] = docUrl;
    }

    await vendor.save();

    // Auto-assign to City Admins if city is set/updated
    if (vendor.address && vendor.address.city) {
      try {
        const City = require('../../models/City');
        const Admin = require('../../models/Admin');

        // Find the city document matching the vendor's city name
        const cityDoc = await City.findOne({ name: new RegExp(`^${vendor.address.city}$`, 'i') });
        if (cityDoc) {
          // Add this vendor to all City Admins assigned to this city
          await Admin.updateMany(
            {
              role: { $in: ['CITY_ADMIN', 'admin'] },
              assignedCities: cityDoc._id
            },
            { $addToSet: { assignedVendors: vendor._id } }
          );
        }
      } catch (assignError) {
        console.error('Error auto-assigning vendor to city admins:', assignError);
      }
    }

    // Report the admin's assignment when there is one — that is what the vendor is actually
    // allowed to work in — and only fall back to the legacy single field for unassigned vendors.
    // Matches getProfile above, so every screen shows the same zones.
    const assignedZoneIds = (Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0)
      ? vendor.zoneIds
      : (vendor.zoneId ? [vendor.zoneId] : []);

    let zoneStatus = { inZone: true };
    if (assignedZoneIds.length > 0) {
      const Zone = require('../../models/Zone');
      const vendorZones = await Zone.find({ _id: { $in: assignedZoneIds } }).select('name');
      if (vendorZones.length > 0) {
        zoneStatus.inZone = true;
        zoneStatus.zoneName = vendorZones.map(z => z.name).join(', ');
        zoneStatus.zones = vendorZones.map(z => ({ id: z._id, name: z.name }));
      }
    } else if (vendor.address && vendor.address.lat && vendor.address.lng) {
      const { findNearestZone } = require('../../services/zoneService');
      zoneStatus.inZone = false;
      const nearestZone = await findNearestZone(parseFloat(vendor.address.lat), parseFloat(vendor.address.lng));
      if (nearestZone) {
        zoneStatus.nearestZone = {
          name: nearestZone.name,
          distanceKm: nearestZone.distanceKm
        };
      }
    }

    const rawServices = vendor.service || [];
    const Category = require('../../models/Category');
    const resolvedServices = await Promise.all(rawServices.map(async (item) => {
      if (/^[0-9a-fA-F]{24}$/.test(item)) {
        const cat = await Category.findById(item);
        return cat ? cat.title : item;
      }
      return item;
    }));

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      zoneStatus,
      vendor: {
        id: vendor._id,
        name: vendor.name,
        businessName: vendor.businessName,
        email: vendor.email,
        phone: vendor.phone,
        service: resolvedServices,
        address: vendor.address,
        approvalStatus: vendor.approvalStatus,
        isPhoneVerified: vendor.isPhoneVerified,
        isEmailVerified: vendor.isEmailVerified,
        profilePhoto: vendor.profilePhoto,
        skills: vendor.skills,
        settings: vendor.settings,
        isOnline: vendor.isOnline || false,
        availability: vendor.availability || 'OFFLINE',
        aadhar: vendor.aadhar || null,
        pan: vendor.pan || null,
        otherDocuments: vendor.otherDocuments || null,
        policeVerification: vendor.policeVerification || null
      }
    });
  } catch (error) {
    console.error('Update vendor profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update profile. Please try again.'
    });
  }
};

/**
 * Update vendor address
 */
const updateAddress = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const vendorId = req.user.id;
    const { fullAddress, lat, lng } = req.body;

    if (!fullAddress || !lat || !lng) {
      return res.status(400).json({
        success: false,
        message: 'Full address and coordinates are required'
      });
    }

    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor not found'
      });
    }

    // Update address with coordinates
    vendor.address = {
      ...vendor.address,
      fullAddress: fullAddress.trim(),
      lat: parseFloat(lat),
      lng: parseFloat(lng)
    };

    // Sync GeoJSON geoLocation
    vendor.geoLocation = {
      type: 'Point',
      coordinates: [parseFloat(lng), parseFloat(lat)]
    };

    const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
    const matchedZone = await findZoneByLocation(parseFloat(lat), parseFloat(lng));

    // The zone a vendor may WORK in is the admin's `zoneIds` assignment, not wherever their
    // address happens to sit. Only vendors with no assignment fall back to the address-derived
    // zone; otherwise a vendor could re-grant themselves a zone an admin had just removed.
    const hasAdminAssignment = Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0;

    let zoneStatus = { inZone: true };
    if (matchedZone) {
      if (!hasAdminAssignment) vendor.zoneId = matchedZone._id;
      zoneStatus.inZone = true;
      zoneStatus.zoneName = matchedZone.name;
    } else {
      if (!hasAdminAssignment) vendor.zoneId = null;
      zoneStatus.inZone = false;
      const nearestZone = await findNearestZone(parseFloat(lat), parseFloat(lng));
      if (nearestZone) {
        zoneStatus.nearestZone = {
          name: nearestZone.name,
          distanceKm: nearestZone.distanceKm
        };
      }
    }

    await vendor.save();

    res.status(200).json({
      success: true,
      message: 'Address updated successfully',
      address: vendor.address,
      zoneStatus
    });
  } catch (error) {
    console.error('Update vendor address error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update address. Please try again.'
    });
  }
};

/**
 * Update vendor real-time location
 */
const updateLocation = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { lat, lng } = req.body;

    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ success: false, message: 'Latitude and Longitude are required' });
    }

    const { findZoneByLocation, findNearestZone } = require('../../services/zoneService');
    const matchedZone = await findZoneByLocation(parseFloat(lat), parseFloat(lng));

    let responseData = { success: true, message: 'Location updated' };
    let zoneUpdate = null;

    if (matchedZone) {
      zoneUpdate = matchedZone._id;
      responseData.inZone = true;
      responseData.zoneName = matchedZone.name;
    } else {
      const nearestZone = await findNearestZone(parseFloat(lat), parseFloat(lng));
      responseData.inZone = false;
      if (nearestZone) {
        responseData.nearestZone = {
          name: nearestZone.name,
          distanceKm: nearestZone.distanceKm
        };
      }
    }

    const locationUpdate = {
      location: { lat: parseFloat(lat), lng: parseFloat(lng), updatedAt: new Date() },
      geoLocation: {
        type: 'Point',
        coordinates: [parseFloat(lng), parseFloat(lat)]
      }
    };

    // The admin's zoneIds assignment decides where a vendor may WORK. Their GPS only says
    // where they happen to be standing, and the two are legitimately different — a vendor
    // living in Indore can be assigned to serve Kudwa, Gondia.
    //
    // This used to write `zoneId: zoneUpdate` unconditionally, so every location ping from the
    // vendor app overwrote the admin's assignment with whatever zone their phone was in (or
    // null, when they were outside every zone). Two things made that invisible: it is a
    // background ping, not a user action, and findByIdAndUpdate does NOT fire the pre('save')
    // hook that normally pulls zoneId back in line with zoneIds. The result was a vendor
    // assigned to Gondia whose stored zone kept reverting to Indore.
    //
    // Same guard the address/profile paths already use (see updateProfile above).
    const assignment = await Vendor.findById(vendorId).select('zoneIds').lean();
    const hasAdminAssignment = Array.isArray(assignment?.zoneIds) && assignment.zoneIds.length > 0;

    if (!hasAdminAssignment) {
      locationUpdate.zoneId = zoneUpdate;
    } else if (zoneUpdate && !assignment.zoneIds.some(z => String(z) === String(zoneUpdate))) {
      console.log(
        `[UpdateLocation] Vendor ${vendorId} is physically in zone ${zoneUpdate} but is assigned ` +
        `to ${assignment.zoneIds.join(', ')}. Keeping the admin assignment.`
      );
    }

    await Vendor.findByIdAndUpdate(vendorId, locationUpdate);

    res.status(200).json(responseData);
  } catch (error) {
    console.error('Vendor location update error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Toggle online/offline status
 */
const updateStatus = async (req, res) => {
  try {
    const vendorId = req.user.id;
    const { isOnline } = req.body;

    if (isOnline === undefined) {
      return res.status(400).json({ success: false, message: 'isOnline status is required' });
    }

    const isWorkerRole = req.userRole === 'WORKER' || req.user?.role === 'WORKER';

    if (isWorkerRole) {
      const Worker = require('../../models/Worker');
      const worker = await Worker.findById(vendorId);
      if (!worker) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }

      worker.status = isOnline ? 'ONLINE' : 'OFFLINE';
      await worker.save();

      return res.status(200).json({
        success: true,
        message: `Worker status updated to ${isOnline ? 'Online' : 'Offline'}`,
        isOnline,
        availability: worker.status
      });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    if (!vendor.isActive) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Your account is inactive. Please contact support.'
      });
    }

    // A vendor cannot go online until subscription is active and training is completed.
    // (requireTrainingComplete on this route already blocks the training case; this covers
    // subscription so the toggle can't be flipped on even briefly before being reverted.)
    if (isOnline && !vendor.isSubscriptionActive) {
      return res.status(403).json({
        success: false,
        code: 'SUBSCRIPTION_REQUIRED',
        message: 'Active subscription required to go online.'
      });
    }

    const VendorOfflineRequest = require('../../models/VendorOfflineRequest');
    const { ensureVendorOnlineIfAllowed, releaseOffline } = require('../../services/vendorOfflineService');

    if (!isOnline) {
      return res.status(400).json({
        success: false,
        code: 'SCHEDULE_OFFLINE_REQUIRED',
        message: 'Going offline requires admin-approved schedule. Please submit a future offline request.'
      });
    }

    const activeWindow = await VendorOfflineRequest.findOne({
      vendorId,
      status: { $in: ['active', 'approved'] },
      windowEnd: { $gt: new Date() },
      windowStart: { $lte: new Date() }
    }).select('_id').lean();

    if (activeWindow) {
      return res.status(400).json({
        success: false,
        code: 'OFFLINE_WINDOW_ACTIVE',
        message: 'You are in an admin-approved offline window. Ask admin to cancel it to go online early.'
      });
    }

    await releaseOffline(vendorId);
    const result = await ensureVendorOnlineIfAllowed(vendorId);
    const refreshed = await Vendor.findById(vendorId).select('isOnline availability availabilityStatus').lean();
    const finalIsOnline = refreshed?.isOnline ?? result.isOnline;

    res.status(200).json({
      success: true,
      message: finalIsOnline ? 'You are now Online' : 'You cannot go online yet',
      isOnline: finalIsOnline,
      availability: refreshed?.availability
    });
  } catch (error) {
    console.error('Vendor status update error:', error);
    res.status(500).json({ success: false, message: 'Server error while updating status' });
  }
};

module.exports = {
  getProfile,
  updateProfile,
  updateAddress,
  updateLocation,
  updateStatus
};

