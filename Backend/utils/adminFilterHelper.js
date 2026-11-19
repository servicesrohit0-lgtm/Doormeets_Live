const City = require('../models/City');

/**
 * Generates MongoDB filter objects for CITY_ADMIN based on assigned cities and assigned vendors.
 * Returns empty objects for SUPER_ADMIN (no restrictions).
 */

const Zone = require('../models/Zone');
const mongoose = require('mongoose');

// find()/countDocuments() cast id strings to ObjectIds, but aggregate() $match does NOT — so a
// string-valued zone filter silently matched nothing in every aggregation (analytics, reports,
// dashboards), leaving zone admins with empty/zero stats. Filters are therefore built with real
// ObjectIds, which work identically in both.
const toObjectIds = (ids = []) =>
  ids.map(id => (mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(String(id)) : id));

/**
 * Get the basic filter configuration for a given admin user
 * @param {Object} admin - The req.user or req.admin object
 * @returns {Promise<{ isScopedAdmin: boolean, isCityAdmin: boolean, isZoneAdmin: boolean, cityNames: string[], zoneIds: string[], vendorIds: string[], hasAccess: boolean }>}
 */
const getAdminFilterConfig = async (admin) => {
  if (!admin || admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin') {
    return { isScopedAdmin: false, isCityAdmin: false, isZoneAdmin: false, cityNames: [], zoneIds: [], vendorIds: [], hasAccess: true };
  }

  // Roles & Permissions: the admin's role decides the zone rule (see utils/adminAccess).
  if (admin.roleId && admin.zoneScopeMode === 'all') {
    return { isScopedAdmin: false, isCityAdmin: false, isZoneAdmin: false, cityNames: [], zoneIds: [], vendorIds: [], hasAccess: true };
  }
  if (admin.roleId && admin.zoneScopeMode === 'none') {
    return { isScopedAdmin: true, isCityAdmin: false, isZoneAdmin: true, cityNames: [], zoneIds: [], vendorIds: [], hasAccess: false };
  }

  const isZoneAdmin = admin.role === 'ZONE_ADMIN' || (admin.assignedZones && admin.assignedZones.length > 0) || !!admin.zoneId;
  const isCityAdmin = admin.role === 'CITY_ADMIN';

  const config = {
    isScopedAdmin: true,
    isCityAdmin,
    isZoneAdmin,
    cityNames: [],
    zoneIds: [],
    vendorIds: admin.assignedVendors || [],
    hasAccess: false
  };

  if (isZoneAdmin) {
    const rawZoneIds = [];
    if (admin.zoneId) rawZoneIds.push(admin.zoneId);
    if (admin.assignedZones && admin.assignedZones.length > 0) {
      admin.assignedZones.forEach(z => rawZoneIds.push(z._id || z));
    }
    config.zoneIds = [...new Set(rawZoneIds.map(id => id.toString()))];
    config.hasAccess = config.zoneIds.length > 0 || config.vendorIds.length > 0;
  }

  if (isCityAdmin && admin.assignedCities && admin.assignedCities.length > 0) {
    const cities = await City.find({ _id: { $in: admin.assignedCities } });
    config.cityNames = cities.map(c => new RegExp(`^${c.name}$`, 'i'));
    config.hasAccess = true;
  }

  return config;
};

/**
 * Filter for Vendor collections.
 */
const getVendorQueryFilter = async (admin, cityField = 'address.city') => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return {};

  if (!config.hasAccess) {
    return { _id: null };
  }

  if (config.isZoneAdmin && config.zoneIds.length > 0) {
    // 1. Match vendors explicitly mapped to the zoneId or zoneIds array
    const query = {
      $or: [
        { zoneId: { $in: toObjectIds(config.zoneIds) } },
        { zoneIds: { $in: toObjectIds(config.zoneIds) } }
      ]
    };

    // 2. Also query zones by name to match vendor city/address string
    const assignedZonesDocs = await Zone.find({ _id: { $in: config.zoneIds } }).select('name coordinates');
    const zoneCityNames = assignedZonesDocs.map(z => new RegExp(z.name, 'i'));

    if (zoneCityNames.length > 0) {
      query.$or.push({ [cityField]: { $in: zoneCityNames } });
      query.$or.push({ 'address.fullAddress': { $in: zoneCityNames } });
    }

    if (config.vendorIds.length > 0) {
      query.$or.push({ _id: { $in: config.vendorIds } });
    }

    return query;
  }

  if (config.vendorIds.length === 0 && config.cityNames.length === 0) {
    return { _id: null };
  }

  const filters = [];
  if (config.cityNames.length > 0) filters.push({ [cityField]: { $in: config.cityNames } });
  if (config.vendorIds.length > 0) filters.push({ _id: { $in: config.vendorIds } });

  return filters.length > 0 ? { $or: filters } : {};
};

/**
 * For collections that reference a vendor (requests, training attempts, ...): {} for Super
 * Admin, otherwise { [field]: { $in: <ids of vendors inside the admin's zones> } }.
 */
const getVendorIdScope = async (admin, field = 'vendorId') => {
  const vendorFilter = await getVendorQueryFilter(admin);
  if (Object.keys(vendorFilter).length === 0) return {};
  const Vendor = require('../models/Vendor');
  const ids = await Vendor.distinct('_id', vendorFilter);
  return { [field]: { $in: ids } };
};

/** True when the vendor is inside the admin's scope (always true for Super Admin). */
const isVendorInScope = async (admin, vendorId) => {
  const vendorFilter = await getVendorQueryFilter(admin);
  if (Object.keys(vendorFilter).length === 0) return true;
  const Vendor = require('../models/Vendor');
  return !!(await Vendor.exists({ $and: [{ _id: vendorId }, vendorFilter] }));
};

/**
 * Filter for Worker collections.
 */
const getWorkerQueryFilter = async (admin, cityField = 'address.city') => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return {};

  if (!config.hasAccess) {
    return { _id: null };
  }

  if (config.isZoneAdmin && config.zoneIds.length > 0) {
    const assignedZonesDocs = await Zone.find({ _id: { $in: config.zoneIds } }).select('name');
    const zoneNames = assignedZonesDocs.map(z => new RegExp(z.name, 'i'));
    return {
      $or: [
        { [cityField]: { $in: zoneNames } },
        { 'address.fullAddress': { $in: zoneNames } },
        { zoneId: { $in: toObjectIds(config.zoneIds) } },
        { zoneIds: { $in: toObjectIds(config.zoneIds) } }
      ]
    };
  }

  return {
    [cityField]: { $in: config.cityNames }
  };
};

/**
 * Filter for Booking collections.
 */
const getBookingQueryFilter = async (admin) => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return {};

  if (!config.hasAccess) {
    return { _id: null };
  }

  if (config.isZoneAdmin && config.zoneIds.length > 0) {
    const assignedZonesDocs = await Zone.find({ _id: { $in: config.zoneIds } }).select('name');
    const zoneNames = assignedZonesDocs.map(z => new RegExp(z.name, 'i'));
    return {
      $or: [
        { zoneId: { $in: toObjectIds(config.zoneIds) } },
        { 'address.city': { $in: zoneNames } },
        { 'address.fullAddress': { $in: zoneNames } }
      ]
    };
  }

  return {
    $or: [
      { vendorId: null },
      { vendorId: { $in: toObjectIds(config.vendorIds) } }
    ]
  };
};

/**
 * Applies the filter to an aggregation pipeline's $match stage.
 */
const getAggregateMatchFilter = async (admin, type = 'booking') => {
  if (type === 'vendor') return getVendorQueryFilter(admin);
  if (type === 'worker') return getWorkerQueryFilter(admin);
  if (type === 'cityOnly') return getCityOnlyFilter(admin);
  return getBookingQueryFilter(admin);
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Ray-casting point-in-polygon on a GeoJSON ring of [lng, lat] pairs.
const pointInRing = (lat, lng, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
};

/**
 * Ids of every User that belongs to the given zones — saved address inside the polygon, or a
 * booking placed in the zone. See getCityOnlyFilter for why the city-name match alone is not
 * enough.
 */
const resolveZoneUserIds = async (zoneDocs) => {
  const User = require('../models/User');
  const Booking = require('../models/Booking');
  const ids = new Set();

  try {
    const bookingUsers = await Booking.distinct('userId', { zoneId: { $in: zoneDocs.map(z => z._id) } });
    bookingUsers.forEach(id => id && ids.add(id.toString()));
  } catch (e) {
    console.error('[AdminFilter] zone booking-user lookup failed:', e.message);
  }

  for (const zone of zoneDocs) {
    const rings = zone.coordinates?.coordinates;
    if (!Array.isArray(rings) || !rings[0] || rings[0].length < 3) continue;
    const outer = rings[0];
    const lngs = outer.map(p => p[0]);
    const lats = outer.map(p => p[1]);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    try {
      // Bounding-box prefilter in Mongo, exact polygon test in memory.
      const candidates = await User.find({
        addresses: { $elemMatch: { lat: { $gte: minLat, $lte: maxLat }, lng: { $gte: minLng, $lte: maxLng } } }
      }).select('addresses.lat addresses.lng').lean();
      candidates.forEach(u => {
        if ((u.addresses || []).some(a => typeof a.lat === 'number' && typeof a.lng === 'number' && pointInRing(a.lat, a.lng, outer))) {
          ids.add(u._id.toString());
        }
      });
    } catch (e) {
      console.error('[AdminFilter] zone address lookup failed:', e.message);
    }
  }

  return Array.from(ids);
};

/**
 * Filter for collections that only have a city, no vendorId/zoneId (User's `addresses[].city`).
 * Was CITY_ADMIN-only and returned {} — no restriction at all — for a ZONE_ADMIN, so a zone
 * admin (assigned e.g. Indore or Kudwa, not a whole city) saw every user on the platform in User
 * Management. A zone admin is now scoped the same way Vendor/Worker/Booking already are: matching
 * the assigned zone's NAME against the user's saved address city (User has no zoneId field to
 * match directly). Approximate (depends on the address string actually naming the zone), but the
 * same approach already used everywhere else a zone-scoped admin has to reach a city-only field.
 */
const getCityOnlyFilter = async (admin, cityField = 'addresses.city') => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return {}; // Super Admin — no restriction

  if (config.isZoneAdmin) {
    // Scoped as a zone admin but assigned no zone at all — sees nothing, same convention
    // getZoneMatchFilter already uses, rather than falling through to the "not a city admin"
    // branch below, which used to return {} (no restriction) for exactly this case.
    if (config.zoneIds.length === 0) return { _id: null };

    // A zone admin who has an IVR line of their own sees ONLY the users the Super Admin assigned to it
    // (not the rest of the zone). One without a line keeps the zone-wide view.
    if (cityField === 'addresses.city') {
      const adminId = admin && (admin._id || admin.id);
      if (adminId && mongoose.isValidObjectId(String(adminId))) {
        const lines = await require('../models/IvrNumber').find({ adminId, isActive: { $ne: false } }).select('_id').lean();
        if (lines.length) return { 'crm.ivrAgentId': { $in: lines.map((l) => l._id) } };
      }
    }
    const assignedZonesDocs = await Zone.find({ _id: { $in: config.zoneIds } }).select('name coordinates');
    const zoneNames = assignedZonesDocs.map(z => new RegExp(escapeRegex(z.name), 'i'));
    if (zoneNames.length === 0) return { _id: null };

    // Only the User collection (addresses.city) can be resolved to a zone geographically.
    if (cityField !== 'addresses.city') return { [cityField]: { $in: zoneNames } };

    // User has no zoneId, so matching the zone NAME against a saved address's free-text city
    // alone missed most of a zone's real customers: a city typed/geocoded as "Gondiya" or a
    // district name, a user with no saved address yet, or a zone named differently from the
    // city (e.g. "Gondia Zone"). A user belongs to a zone if ANY of these hold:
    //   1. a saved address city names the zone,
    //   2. a saved address lat/lng falls inside the zone polygon,
    //   3. they have placed a booking in the zone (Booking.zoneId is set from coordinates).
    const userIds = await resolveZoneUserIds(assignedZonesDocs);
    const or = [{ [cityField]: { $in: zoneNames } }];
    if (userIds.length > 0) or.push({ _id: { $in: userIds } });
    //   4. the admin / the Excel import put them in this zone by hand (Admin > Users, crm.zoneId):
    //      a person added for support calls may have no address and no booking yet.
    or.push({ 'crm.zoneId': { $in: toObjectIds(config.zoneIds) } });
    return { $or: or };
  }

  if (!config.isCityAdmin) return {};

  if (!config.hasAccess) {
    return { _id: null };
  }

  return { [cityField]: { $in: config.cityNames } };
};

/**
 * Lightweight zone-scope summary for the zone middleware and any controller that just needs
 * "am I restricted, and to which zones" without the full city/vendor filter-building logic
 * above. Super Admin → isSuperAdmin:true, zoneIds:[] (no restriction).
 */
const getAdminZoneScope = async (admin) => {
  const config = await getAdminFilterConfig(admin);
  return {
    isSuperAdmin: !config.isScopedAdmin,
    isZoneAdmin: config.isZoneAdmin,
    zoneIds: config.zoneIds
  };
};

/**
 * Generic zone filter for any collection that carries a direct zoneId (or zoneIds array)
 * field and has no bespoke helper above (Transaction, Withdrawal, Settlement, Worker, Review,
 * Ticket, PromoCode, OfferBanner, ...). Pass includeGlobal:true for array fields that use the
 * "empty = global/all zones" convention (e.g. Category.zoneIds, PromoCode.zoneIds).
 */
const getZoneMatchFilter = async (admin, zoneField = 'zoneId', { includeGlobal = false } = {}) => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return {}; // Super Admin — no restriction
  if (!config.isZoneAdmin || config.zoneIds.length === 0) return { _id: null }; // scoped but no zone assigned — sees nothing

  if (includeGlobal) {
    return {
      $or: [
        { [zoneField]: { $in: toObjectIds(config.zoneIds) } },
        { [zoneField]: { $exists: false } },
        { [zoneField]: { $size: 0 } }
      ]
    };
  }

  return { [zoneField]: { $in: toObjectIds(config.zoneIds) } };
};

/**
 * Adds an admin scope filter to a query without losing anything: it always goes into $and.
 * The scope filters above return a top-level $or, so a plain Object.assign either wiped a search
 * $or already on the query (search did nothing), or a search $or set afterwards wiped the scope
 * (a zone admin searching saw every zone).
 */
const addScope = (query, filter) => {
  if (!filter || Object.keys(filter).length === 0) return query;
  query.$and = [...(query.$and || []), filter];
  return query;
};

module.exports = {
  addScope,
  getAdminFilterConfig,
  getVendorQueryFilter,
  getVendorIdScope,
  isVendorInScope,
  getWorkerQueryFilter,
  getBookingQueryFilter,
  getCityOnlyFilter,
  getAggregateMatchFilter,
  getAdminZoneScope,
  getZoneMatchFilter
};
