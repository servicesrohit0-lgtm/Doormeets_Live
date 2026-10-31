const mongoose = require('mongoose');
const { isVendorInScope, getZoneMatchFilter, getAdminFilterConfig, getBookingQueryFilter } = require('../utils/adminFilterHelper');

/**
 * Zone check for admin routes that open one record by its id (/vendors/:id, /workers/:id,
 * /shop-owners/:id, settlement money routes ...). The lists are already zone-filtered; without this a
 * zone admin could still open, edit or move money on another zone's record by typing its id.
 * Super Admin and all-zones admins pass. A record that does not exist is left to the handler (404).
 * Must run after authenticate (it reads req.user).
 */
const inZones = async (admin, Model, id, fields) => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return true;
  if (!config.isZoneAdmin) return true; // older city admins: their lists filter by city, left as before
  const zf = await getZoneMatchFilter(admin, 'zoneId');
  if (!zf.zoneId) return false; // zone admin with no zone: sees nothing
  return !!(await Model.exists({ _id: id, $or: fields.map((f) => ({ [f]: zf.zoneId })) }));
};

const workerOk = (admin, id) => inZones(admin, require('../models/Worker'), id, ['zoneId', 'zoneIds']);

// a withdrawal / settlement belongs to the zone of its vendor (or worker)
const ownerOk = (modelName) => async (admin, id) => {
  const config = await getAdminFilterConfig(admin);
  if (!config.isScopedAdmin) return true;
  const doc = await require(`../models/${modelName}`).findById(id).select('vendorId workerId').lean();
  if (!doc) return false;
  if (doc.vendorId) return isVendorInScope(admin, doc.vendorId);
  if (doc.workerId) return workerOk(admin, doc.workerId);
  return true;
};

const guard = (modelName, inScope, param = 'id') => async (req, res, next) => {
  try {
    const id = req.params[param];
    if (!mongoose.isValidObjectId(id)) return next();
    if (await inScope(req.user, id)) return next();
    if (!(await require(`../models/${modelName}`).exists({ _id: id }))) return next();
    return res.status(403).json({ success: false, code: 'OUT_OF_ZONE', message: 'This record belongs to a zone you do not manage.' });
  } catch (err) {
    console.error('[recordScope] zone check failed:', err);
    return res.status(500).json({ success: false, message: 'Zone check failed' });
  }
};

const vendorInScope = guard('Vendor', (admin, id) => isVendorInScope(admin, id));
const vendorParamInScope = guard('Vendor', (admin, id) => isVendorInScope(admin, id), 'vendorId');
const workerInScope = guard('Worker', workerOk);
const shopOwnerInScope = guard('ShopOwner', (admin, id) => inZones(admin, require('../models/ShopOwner'), id, ['zoneId']));
// same rule as the bookings the admin can see (zone, or the zone name in the address)
const bookingOk = async (admin, id) => {
  const f = await getBookingQueryFilter(admin);
  if (Object.keys(f).length === 0) return true;
  return !!(await require('../models/Booking').exists({ $and: [{ _id: id }, f] }));
};
const bookingInScope = guard('Booking', bookingOk);

// a customer belongs to the zone their address, bookings or support record puts them in
const customerOk = async (admin, id) => {
  const { getCityOnlyFilter } = require('../utils/adminFilterHelper');
  const f = await getCityOnlyFilter(admin);
  if (Object.keys(f).length === 0) return true;
  return !!(await require('../models/User').exists({ $and: [{ _id: id }, f] }));
};
const customerInScope = guard('User', customerOk);
const withdrawalInScope = guard('Withdrawal', ownerOk('Withdrawal'), 'withdrawalId');
const settlementInScope = guard('Settlement', ownerOk('Settlement'), 'settlementId');

module.exports = { bookingInScope, customerInScope, vendorInScope, vendorParamInScope, workerInScope, shopOwnerInScope, withdrawalInScope, settlementInScope };
