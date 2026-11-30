const axios = require('axios');


const filterReservedVendors = (vendors, newBookingEndTime) => {
  if (!newBookingEndTime || !vendors || !vendors.length) return vendors;
  return vendors.filter(v => {
    if (v.reservedFrom && newBookingEndTime > new Date(v.reservedFrom)) {
      console.log(`[LocationService] Filtering out vendor ${v.name || v._id} due to overlap. New job ends: ${newBookingEndTime.toISOString()}, reservedFrom: ${new Date(v.reservedFrom).toISOString()}`);
      return false;
    }
    return true;
  });
};

/**
 * Location Service
 * Handles location-based operations using Google Maps API
 */

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;
const GOOGLE_MAPS_API_URL = 'https://maps.googleapis.com/maps/api';

/**
 * Calculate distance between two coordinates using Haversine formula
 * @param {Object} coord1 - {lat, lng}
 * @param {Object} coord2 - {lat, lng}
 * @returns {number} Distance in kilometers
 */
const calculateDistance = (coord1, coord2) => {
  const R = 6371; // Earth's radius in kilometers
  const dLat = (coord2.lat - coord1.lat) * Math.PI / 180;
  const dLng = (coord2.lng - coord1.lng) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(coord1.lat * Math.PI / 180) * Math.cos(coord2.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

/**
 * Geocode address to coordinates using Google Maps API
 * @param {string} address - Full address string
 * @returns {Promise<Object>} {lat, lng} coordinates
 */
const geocodeAddress = async (address) => {
  try {
    if (!GOOGLE_MAPS_API_KEY) {
      console.warn('Google Maps API key not configured, geocoding skipped');
      return null;
    }

    const response = await axios.get(`${GOOGLE_MAPS_API_URL}/geocode/json`, {
      params: {
        address: address,
        key: GOOGLE_MAPS_API_KEY
      }
    });

    if (response.data.status === 'OK' && response.data.results.length > 0) {
      const location = response.data.results[0].geometry.location;
      return {
        lat: location.lat,
        lng: location.lng
      };
    }

    throw new Error(`Geocoding failed: ${response.data.status}`);
  } catch (error) {
    console.error('Geocoding error:', error);
    return null;
  }
};

const _buildVendorQuery = (filters = {}) => {
  const { VENDOR_STATUS } = require('../utils/constants');

  const checkCashLimit = filters.checkCashLimit;
  const serviceCategory = filters.service;

  const queryFilters = { ...filters };
  delete queryFilters.checkCashLimit;
  delete queryFilters.service;
  delete queryFilters.city;
  delete queryFilters.scheduledDate;
  delete queryFilters.timeSlot;
  delete queryFilters.scheduledTime;
  delete queryFilters.bookingType;
  delete queryFilters.minWalletBalance;

  const { isScheduledSlotBooking, dispatchAvailability } = require('./slotAvailabilityService');

  const baseQuery = {
    approvalStatus: VENDOR_STATUS.APPROVED,
    isActive: true,
    isOnline: true, // Only fetch online vendors for bookings
    // Instant bookings need an AVAILABLE vendor; a scheduled slot also reaches one who is
    // ON_JOB right now, and filterConflictVendors then checks the slot itself.
    availability: dispatchAvailability(isScheduledSlotBooking(filters)),
    // A vendor must have BOTH an active subscription AND completed training before any new
    // booking is dispatched to them — training itself stays watchable without a subscription
    // (see server.js), this is the one place that actually gates receiving work.
    isSubscriptionActive: true,
    'training.status': 'completed',
    ...queryFilters
  };

  // Category.minWalletBalance used to also gate DISPATCH here — a vendor below the balance
  // never even saw the request. That's wrong: the request should reach every vendor who's
  // eligible (category/sub-category/zone) and online; only whether they can ACCEPT it should
  // depend on their wallet balance. That check already exists, correctly, in
  // vendorBookingController.js's accept handler ("Please recharge your wallet..."). Filtering
  // it here too just meant some eligible online vendors silently never got notified at all.

  if (filters.city) {
    baseQuery['address.city'] = { $regex: new RegExp(filters.city, 'i') };
  }

  if (serviceCategory) {
    const categoryRegex = new RegExp(`^${serviceCategory}$`, 'i');
    // Composed under $and, not as a bare $or. findNearbyVendors adds its own zone $or to this
    // query object, and a second top-level $or key would silently overwrite this one —
    // dropping the category restriction entirely.
    baseQuery.$and = [
      ...(baseQuery.$and || []),
      {
        $or: [
          { categories: { $in: [categoryRegex] } },
          { service: { $in: [categoryRegex] } }
        ]
      }
    ];
  }

  if (checkCashLimit) {
    baseQuery.$expr = { $lte: ["$wallet.dues", "$wallet.cashLimit"] };
  }

  return baseQuery;
};

/**
 * Find vendors within specified radius of a location
 */
const findNearbyVendors = async (centerLocation, radiusKm = 10, filters = {}) => {
  const Vendor = require('../models/Vendor');
  const Settings = require('../models/Settings');
  const { getNearbyVendorsFromCache, isRedisConnected } = require('./redisService');

  // The reservedFrom hold applies to instant bookings only. It is a single "busy from here on"
  // timestamp, so on a scheduled slot it also rejected later slots and later days; the slot
  // check (filterConflictVendors) covers those against each job's real window.
  let newBookingEndTime = null;
  const { resolveWindow, isScheduledSlotBooking } = require('./slotAvailabilityService');
  if (filters.scheduledDate && filters.timeSlot?.end && !isScheduledSlotBooking(filters)) {
    // Shared resolver: an instant booking's timeSlot ("Now" / "45 mins") is not a clock time,
    // and the old local parser turned it into a ~45-hour block.
    newBookingEndTime = resolveWindow(filters.scheduledDate, filters.timeSlot, filters.scheduledTime).end;
  }

  if (!centerLocation || typeof centerLocation.lat !== 'number' || typeof centerLocation.lng !== 'number') {
    // No reliable coordinates means we cannot determine which zone this booking belongs to.
    // We deliberately do NOT fall back to a city-wide vendor search here — a city can span
    // several zones (e.g. Gondia has Kudwa/Jaistambh/Tirora/Amgaon), and matching a vendor
    // from the wrong zone within the same city is exactly the cross-zone leak this function
    // exists to prevent. Returning no vendors routes the booking to admin for manual,
    // zone-aware assignment instead.
    console.warn('[LocationService] Invalid/missing coordinates — cannot resolve zone, skipping city-wide fallback to avoid cross-zone matches.');
    return [];
  }

  try {
    const { findZoneByLocation } = require('./zoneService');
    const matchedZone = await findZoneByLocation(centerLocation.lat, centerLocation.lng);

    if (!matchedZone) {
      console.log(`[LocationService] Booking location (${centerLocation.lat}, ${centerLocation.lng}) is outside all active Polygon Zones. Empty array returned for manual assignment.`);
      return [];
    }

    console.log(`[LocationService] Booking location matches Zone: ${matchedZone.name} (${matchedZone._id})`);

    const baseQuery = _buildVendorQuery(filters);
    // Same authorisation rule the eligibility pass uses — the admin's zoneIds assignment wins,
    // and the legacy zoneId (which the vendor's own address screen overwrites) is only a
    // fallback for vendors with no assignment. See vendorMatchService.zoneMatchCondition.
    // Added to $and so it composes with any category $or the base query already set, instead
    // of replacing it.
    const { zoneMatchCondition } = require('./vendorMatchService');
    const zoneQuery = {
      ...baseQuery,
      $and: [
        ...(baseQuery.$and || []),
        zoneMatchCondition(matchedZone._id)
      ]
    };

    let zoneVendors = await Vendor.find(zoneQuery)
      .select('name businessName phone address profilePhoto service rating isOnline availability geoLocation level currentLevel reservedFrom')
      .lean();

    console.log(`[LocationService] Found ${zoneVendors.length} vendors in Zone ${matchedZone.name}`);

    // Zero vendors here is the single most common reason a booking silently lands in
    // pending_admin, and the count above doesn't say WHICH gate removed them. Re-check each
    // gate independently against the same candidate set so the log names the actual cause.
    // Only runs on the failure path, so it costs nothing in the normal case.
    if (zoneVendors.length === 0) {
      try {
        const candidateFilter = filters._id ? { _id: filters._id } : {};
        const inZone = { $or: [{ zoneId: matchedZone._id }, { zoneIds: matchedZone._id }] };
        const { VENDOR_STATUS } = require('../utils/constants');

        const [total, zoned, approved, active, online, available] = await Promise.all([
          Vendor.countDocuments(candidateFilter),
          Vendor.countDocuments({ ...candidateFilter, ...inZone }),
          Vendor.countDocuments({ ...candidateFilter, ...inZone, approvalStatus: VENDOR_STATUS.APPROVED }),
          Vendor.countDocuments({ ...candidateFilter, ...inZone, approvalStatus: VENDOR_STATUS.APPROVED, isActive: true }),
          Vendor.countDocuments({ ...candidateFilter, ...inZone, approvalStatus: VENDOR_STATUS.APPROVED, isActive: true, isOnline: true }),
          Vendor.countDocuments({ ...candidateFilter, ...inZone, approvalStatus: VENDOR_STATUS.APPROVED, isActive: true, isOnline: true, availability: baseQuery.availability })
        ]);

        console.warn(
          `[LocationService] NO VENDORS for zone "${matchedZone.name}". Where they were lost: ` +
          `eligible(category/subcategory/brand)=${total} → inZone=${zoned} → approved=${approved} → ` +
          `active=${active} → online=${online} → available=${available}. ` +
          `The first number that drops to 0 is the reason.`
        );
      } catch (diagErr) {
        console.error('[LocationService] Vendor availability diagnostic failed:', diagErr);
      }
    }

    // Calculate distance for sorting and tracking reference (prioritize vendor's pin for this specific zone)
    zoneVendors = zoneVendors.map(vendor => {
      let distance = null;
      let vLat = null;
      let vLng = null;

      if (Array.isArray(vendor.zoneLocations) && vendor.zoneLocations.length > 0 && matchedZone?._id) {
        const targetZoneIdStr = matchedZone._id.toString();
        const matchedZLoc = vendor.zoneLocations.find(zl => zl && zl.zoneId && (zl.zoneId.toString() === targetZoneIdStr || (zl.zoneId._id && zl.zoneId._id.toString() === targetZoneIdStr)));
        if (matchedZLoc && Number.isFinite(matchedZLoc.lat) && Number.isFinite(matchedZLoc.lng)) {
          vLat = matchedZLoc.lat;
          vLng = matchedZLoc.lng;
        }
      }

      if (vLat === null || vLng === null || vLat === 0 || vLng === 0) {
        const locLat = vendor.location?.lat;
        const locLng = vendor.location?.lng;
        const addrLat = vendor.address?.lat;
        const addrLng = vendor.address?.lng;
        const geoLat = vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[1] : null;
        const geoLng = vendor.geoLocation?.coordinates ? vendor.geoLocation.coordinates[0] : null;

        if (locLat && locLng && locLat !== 0 && locLng !== 0) {
          vLat = locLat;
          vLng = locLng;
        } else if (addrLat && addrLng && addrLat !== 0 && addrLng !== 0) {
          vLat = addrLat;
          vLng = addrLng;
        } else if (geoLat && geoLng && geoLat !== 0 && geoLng !== 0) {
          vLat = geoLat;
          vLng = geoLng;
        } else {
          vLat = null;
          vLng = null;
        }
      }

      if (vLat && vLng && vLat !== 0 && vLng !== 0 && Math.abs(vLat) > 0.1 && Math.abs(vLng) > 0.1) {
        distance = calculateDistance(centerLocation, { lat: vLat, lng: vLng });
      }
      return {
        ...vendor,
        distance: distance
      };
    });

    // Filter out conflicting and reserved vendors
    const reservedFiltered = filterReservedVendors(zoneVendors, newBookingEndTime);
    const conflictFiltered = await filterConflictVendors(reservedFiltered, filters.scheduledDate, filters.timeSlot, filters.scheduledTime);

    console.log(`[LocationService] Matched ${conflictFiltered.length} available vendors in zone: ${matchedZone.name}`);

    // Vendors passed the zone/online query but were dropped afterwards — name which filter did
    // it. Without this the log only ever showed "Found N ... Matched 0", with no way to tell a
    // held reservation apart from a slot clash apart from the admin's busy-buffer window.
    if (zoneVendors.length > 0 && conflictFiltered.length === 0) {
      const droppedReserved = zoneVendors.length - reservedFiltered.length;
      const droppedConflict = reservedFiltered.length - conflictFiltered.length;
      console.warn(
        `[LocationService] All ${zoneVendors.length} vendor(s) in "${matchedZone.name}" were filtered out after the zone query: ` +
        `${droppedReserved} held by an existing reservation (reservedFrom), ` +
        `${droppedConflict} busy at the requested slot (existing job + vendorBusyBufferHours window). ` +
        `Requested: ${filters.scheduledDate || 'n/a'} ${filters.timeSlot?.start || filters.scheduledTime || 'n/a'}.`
      );
    }

    return conflictFiltered;
  } catch (error) {
    console.error('Find nearby vendors strict polygon error:', error);
    return [];
  }
};

const getDistanceMatrix = async (origins, destinations) => {
  try {
    if (!GOOGLE_MAPS_API_KEY) {
      console.warn('Google Maps API key not configured, using mock distances');
      // Return mock distances
      return origins.map(() => destinations.map(() => ({ distance: { value: 5000 } })));
    }

    const originsStr = origins.map(coord => `${coord.lat},${coord.lng}`).join('|');
    const destinationsStr = destinations.map(coord => `${coord.lat},${coord.lng}`).join('|');

    const response = await axios.get(`${GOOGLE_MAPS_API_URL}/distancematrix/json`, {
      params: {
        origins: originsStr,
        destinations: destinationsStr,
        key: GOOGLE_MAPS_API_KEY,
        units: 'metric'
      }
    });

    return response.data.rows;
  } catch (error) {
    console.error('Distance matrix error:', error);
    return [];
  }
};

/**
 * Find vendors in a specific city (fallback when coordinates are missing)
 * @param {string} city - City name
 * @param {Object} filters - Additional filters
 * @returns {Promise<Array>} Array of vendors
 */
const findVendorsByCity = async (city, filters = {}, newBookingEndTime = null) => {
  try {
    const Vendor = require('../models/Vendor');
    const baseQuery = _buildVendorQuery({ ...filters, city });

    // Dynamic Service-Wise Minimum Wallet Balance Check (REMOVED)
    // Requests now broadcast to everyone; balance check moved to accept phase.

    console.log(`[LocationService] City search query: ${JSON.stringify(baseQuery)}`);
    const vendors = await Vendor.find(baseQuery)
      .select('name businessName phone address location profilePhoto service rating isOnline availability settings level currentLevel reservedFrom')
      .limit(50);

    console.log(`[LocationService] Found ${vendors.length} vendors in city: ${city}`);
    const results = vendors.map(v => ({ ...v.toObject(), distance: null }));
    return filterReservedVendors(results, newBookingEndTime);
  } catch (error) {
    console.error('Find vendors by city error:', error);
    return [];
  }
};

/**
 * Determines, per-vendor, whether ANY identity (the owner, or one of their online workers) is
 * actually free for the requested slot — not just a raw headcount. Each vendor has an identity
 * pool = {owner} ∪ {each ONLINE worker}. Existing active bookings that overlap the requested
 * window (widened by the admin's Booking Lock Window buffer — Settings.vendorBusyBufferHours)
 * each consume one identity from the pool: a booking with a specific `workerId` consumes exactly
 * that worker; a booking with no `workerId` (self/unassigned) consumes one generic slot. The
 * vendor is excluded from this specific request only if the pool ends up completely empty —
 * e.g. Owner busy + Worker1 busy + Worker3 busy but Worker2 free still lets the vendor through.
 */
/**
 * Drop vendors that have no free owner/worker identity for the requested slot.
 *
 * The rule itself lives in services/slotAvailabilityService.js — the same module the
 * slot-availability endpoint uses — so what a customer is shown in the slot picker and what
 * booking creation enforces are guaranteed to be the same calculation.
 */
const filterConflictVendors = async (vendors, scheduledDate, timeSlot, scheduledTime) => {
  if (!scheduledDate || (!timeSlot?.start && !scheduledTime) || !vendors || !vendors.length) {
    return vendors;
  }

  try {
    const { loadDayContext, isVendorFreeForWindow, resolveWindow } = require('./slotAvailabilityService');

    const vendorIds = vendors.map(v => String(v._id));
    const ctx = await loadDayContext(vendorIds, scheduledDate);

    const { start: requestedStart, end: requestedEnd } = resolveWindow(
      scheduledDate, timeSlot, scheduledTime
    );

    const free = vendors.filter(v => isVendorFreeForWindow(v._id, ctx, requestedStart, requestedEnd));

    const removed = vendors.length - free.length;
    if (removed > 0) {
      console.log(`[LocationService] Filtered out ${removed} vendor(s) with no free identity for the requested slot.`);
    }
    return free;
  } catch (err) {
    // Availability is an optimisation on top of matching; if it fails, fall back to the
    // unfiltered list rather than blocking every booking.
    console.error('[LocationService] Conflict filtering failed, keeping all vendors:', err);
    return vendors;
  }
};

module.exports = {
  geocodeAddress,
  findNearbyVendors,
  findVendorsByCity,
  calculateDistance,
  getDistanceMatrix
};
