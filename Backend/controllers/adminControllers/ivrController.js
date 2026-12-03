const mongoose = require('mongoose');
const IvrNumber = require('../../models/IvrNumber');
const CallPlan = require('../../models/CallPlan');
const Zone = require('../../models/Zone');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Settings = require('../../models/Settings');
const Admin = require('../../models/Admin');
const { configured: callProviderConfigured, initiateMaskedCall } = require('../../services/callMaskingService');
const { getAdminZoneScope, getCityOnlyFilter, getVendorQueryFilter, addScope } = require('../../utils/adminFilterHelper');

/**
 * IVR numbers (Admin > User Management > IVR Numbers).
 *
 * An IVR number is only a line: a name, a number and the one zone it works in. Nobody signs in as one.
 * The Super Admin keeps all of them here, then assigns calls to them on Today's Calls, and a zone admin
 * sees the calls assigned to the numbers of their own zone.
 *
 * A user or a vendor can also be pointed at a number from their list. That is only a default: the next
 * time a call is planned for them it is given that number, and the call can still be moved afterwards.
 */

const clean = (v, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const OID = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const phoneOf = (v) => {
  const digits = String(v ?? '').replace(/\D/g, '');
  const normalized = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return /^\d{6,15}$/.test(normalized) ? normalized : '';
};
const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Pointing people at a number also moves the calls they still have to make (today and later) onto it,
 * so what the admin sees in the list is what the zone admin gets on Today's Calls. Calls already made
 * or skipped, and earlier days, are left alone.
 */
const moveOpenCalls = (subjectType, ids, ivrId) => CallPlan.updateMany(
  { subjectType, subjectId: { $in: ids }, status: 'pending', dayKey: { $gte: IST_DAY.format(new Date()) } },
  { $set: { ivrAgentId: ivrId } }
);

/** Every zone a number works in (zoneIds, or the older single zoneId). */
const zonesOf = (n) => [...new Set([...(n.zoneIds || []), n.zoneId].filter(Boolean).map((z) => String(z._id || z)))];
const OID_LIST = (v) => [...new Set((Array.isArray(v) ? v : [v]).map(OID).filter(Boolean).map(String))].map(OID);

/** The admin manages at least one of the zones (to see / edit / use an existing number). */
const anyZoneAllowed = async (req, zoneIds) => {
  const scope = await getAdminZoneScope(req.user);
  if (scope.isSuperAdmin) return true;
  const mine = new Set((scope.zoneIds || []).map(String));
  return zoneIds.some((z) => mine.has(String(z)));
};
/** Every picked zone must be one the admin manages (the Super Admin may use any). */
const allZonesAllowed = async (req, zoneIds) => {
  const scope = await getAdminZoneScope(req.user);
  if (scope.isSuperAdmin) return true;
  const mine = new Set((scope.zoneIds || []).map(String));
  return zoneIds.every((z) => mine.has(String(z)));
};

/**
 * The zone admin this line belongs to: null (none), or the admin id after checking they are a zone admin
 * who manages at least one of the line's zones. Returns { error:[status,msg] } otherwise.
 */
const checkLineAdmin = async (adminId, zoneIds) => {
  if (adminId === undefined || adminId === null || adminId === '') return { value: null };
  const id = OID(adminId);
  if (!id) return { error: [400, 'Pick a valid zone admin.'] };
  const a = await Admin.findById(id).select('name role assignedZones isActive').lean();
  if (!a || a.isActive === false) return { error: [400, 'That admin was not found or is inactive.'] };
  if (a.role !== 'SUPER_ADMIN') {
    const mine = new Set((a.assignedZones || []).map(String));
    if (!zoneIds.some((z) => mine.has(String(z)))) return { error: [400, `${a.name} does not manage any of this number's zones.`] };
  }
  return { value: id };
};

/** GET /api/admin/crm/ivr/zone-admins?zoneIds=a,b — the admins who may own a line in those zones */
const listZoneAdmins = async (req, res) => {
  try {
    const zoneIds = OID_LIST(String(req.query.zoneIds || '').split(',').filter(Boolean));
    if (!zoneIds.length) return res.json({ success: true, data: [] });
    const rows = await Admin.find({ role: 'ZONE_ADMIN', isActive: { $ne: false }, assignedZones: { $in: zoneIds } }).select('name phone email').sort({ name: 1 }).lean();
    res.json({ success: true, data: rows.map((a) => ({ _id: a._id, name: a.name, phone: a.phone || '', email: a.email || '' })) });
  } catch (error) {
    console.error('[IVR] listZoneAdmins error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the zone admins' });
  }
};

/** GET /api/admin/crm/ivr/:id/people — the users (and vendors) assigned to this number */
const linePeople = async (req, res) => {
  try {
    const id = OID(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'Invalid number.' });
    const line = await IvrNumber.findById(id).select('name number zoneId zoneIds').lean();
    if (!line) return res.status(404).json({ success: false, message: 'Not found' });
    if (!(await anyZoneAllowed(req, zonesOf(line)))) return res.status(403).json({ success: false, message: 'You do not manage that zone.' });
    const [users, vendors] = await Promise.all([
      User.find({ 'crm.ivrAgentId': id, isDeleted: { $ne: true } }).select('name phone').sort({ name: 1 }).limit(1000).lean(),
      Vendor.find({ 'crm.ivrAgentId': id, isDeleted: { $ne: true } }).select('name businessName phone').sort({ name: 1 }).limit(1000).lean()
    ]);
    res.json({
      success: true,
      data: {
        users: users.map((u) => ({ _id: u._id, name: u.name || '', phone: u.phone || '' })),
        vendors: vendors.map((v) => ({ _id: v._id, name: v.businessName || v.name || '', phone: v.phone || '' }))
      }
    });
  } catch (error) {
    console.error('[IVR] linePeople error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the assigned people' });
  }
};

/** GET /api/admin/crm/ivr — the numbers, with what is on each one */
const listAgents = async (req, res) => {
  try {
    const scope = await getAdminZoneScope(req.user);
    const query = {};
    if (!scope.isSuperAdmin) {
      if (!(scope.zoneIds || []).length) return res.json({ success: true, data: [] });
      query.$and = [{ $or: [{ zoneIds: { $in: scope.zoneIds } }, { zoneId: { $in: scope.zoneIds } }] }];
    }
    if (OID(req.query.zoneId)) {
      const z = OID(req.query.zoneId);
      query.$and = [...(query.$and || []), { $or: [{ zoneIds: z }, { zoneId: z }] }];
    }

    const numbers = await IvrNumber.find(query).populate('zoneId', 'name').populate('zoneIds', 'name').populate('adminId', 'name phone').sort({ name: 1 }).lean();
    const ids = numbers.map((n) => n._id);
    const today = IST_DAY.format(new Date());

    const [userCounts, vendorCounts, callCounts] = await Promise.all([
      User.aggregate([{ $match: { 'crm.ivrAgentId': { $in: ids } } }, { $group: { _id: '$crm.ivrAgentId', n: { $sum: 1 } } }]),
      Vendor.aggregate([{ $match: { 'crm.ivrAgentId': { $in: ids } } }, { $group: { _id: '$crm.ivrAgentId', n: { $sum: 1 } } }]),
      CallPlan.aggregate([
        { $match: { ivrAgentId: { $in: ids }, dayKey: today } },
        { $group: { _id: { id: '$ivrAgentId', status: '$status' }, n: { $sum: 1 } } }
      ])
    ]);
    const count = (rows) => new Map(rows.map((c) => [String(c._id), c.n]));
    const byUser = count(userCounts);
    const byVendor = count(vendorCounts);
    const calls = new Map();
    callCounts.forEach((c) => {
      const key = String(c._id.id);
      const row = calls.get(key) || { pending: 0, done: 0 };
      if (c._id.status === 'pending') row.pending += c.n;
      if (c._id.status === 'done') row.done += c.n;
      calls.set(key, row);
    });

    res.json({
      success: true,
      data: numbers.map((n) => ({
        _id: n._id,
        name: n.name,
        number: n.number,
        zone: n.zoneId ? { _id: n.zoneId._id, name: n.zoneId.name } : null,
        // every zone it works in (falls back to the single zone for numbers saved before multi-zone)
        zones: ((n.zoneIds || []).length ? n.zoneIds : (n.zoneId ? [n.zoneId] : []))
          .filter((z) => z && z.name).map((z) => ({ _id: z._id, name: z.name })),
        isActive: n.isActive !== false,
        admin: n.adminId && n.adminId.name ? { _id: n.adminId._id, name: n.adminId.name, phone: n.adminId.phone || '' } : null,
        assignedUsers: byUser.get(String(n._id)) || 0,
        assignedVendors: byVendor.get(String(n._id)) || 0,
        callsToday: calls.get(String(n._id)) || { pending: 0, done: 0 },
        createdAt: n.createdAt
      }))
    });
  } catch (error) {
    console.error('[IVR] listAgents error:', error);
    res.status(500).json({ success: false, message: 'Failed to load the IVR numbers' });
  }
};

/** POST /api/admin/crm/ivr */
const createAgent = async (req, res) => {
  try {
    const name = clean(req.body.name);
    const number = phoneOf(req.body.number);
    const zoneIds = OID_LIST(req.body.zoneIds !== undefined ? req.body.zoneIds : req.body.zoneId);

    if (!name) return res.status(400).json({ success: false, message: 'Enter a name for this number.' });
    if (!number) return res.status(400).json({ success: false, message: 'Enter a numeric agent contact number (6–15 digits).' });
    if (!zoneIds.length) return res.status(400).json({ success: false, message: 'Pick at least one zone this number works in.' });
    if ((await Zone.countDocuments({ _id: { $in: zoneIds } })) !== zoneIds.length) return res.status(400).json({ success: false, message: 'One of those zones no longer exists.' });
    if (!(await allZonesAllowed(req, zoneIds))) return res.status(403).json({ success: false, message: 'You do not manage one of those zones.' });
    if (await IvrNumber.exists({ number })) return res.status(409).json({ success: false, message: 'That IVR number is already added.' });

    const adminCheck = await checkLineAdmin(req.body.adminId, zoneIds);
    if (adminCheck.error) return res.status(adminCheck.error[0]).json({ success: false, message: adminCheck.error[1] });

    const made = await IvrNumber.create({ name, number, zoneId: zoneIds[0], zoneIds, adminId: adminCheck.value, createdBy: req.user?._id || req.user?.id || null });
    res.status(201).json({ success: true, message: `${name} (${number}) added.`, data: { _id: made._id } });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'That IVR number is already added.' });
    console.error('[IVR] createAgent error:', error);
    res.status(500).json({ success: false, message: 'Could not add the number. Please try again.' });
  }
};

/** PUT /api/admin/crm/ivr/:id */
const updateAgent = async (req, res) => {
  try {
    const ivr = await IvrNumber.findById(req.params.id);
    if (!ivr) return res.status(404).json({ success: false, message: 'Not found' });
    if (!(await anyZoneAllowed(req, zonesOf(ivr)))) return res.status(403).json({ success: false, message: 'You do not manage that zone.' });

    if (req.body.name !== undefined) {
      const name = clean(req.body.name);
      if (!name) return res.status(400).json({ success: false, message: 'Name cannot be empty.' });
      ivr.name = name;
    }
    if (req.body.number !== undefined) {
      const number = phoneOf(req.body.number);
      if (!number) return res.status(400).json({ success: false, message: 'Enter a numeric agent contact number (6–15 digits).' });
      if (await IvrNumber.exists({ number, _id: { $ne: ivr._id } })) return res.status(409).json({ success: false, message: 'That IVR number is already added.' });
      ivr.number = number;
    }
    if (req.body.zoneIds !== undefined || req.body.zoneId !== undefined) {
      const zoneIds = OID_LIST(req.body.zoneIds !== undefined ? req.body.zoneIds : req.body.zoneId);
      if (!zoneIds.length) return res.status(400).json({ success: false, message: 'Pick at least one zone this number works in.' });
      if ((await Zone.countDocuments({ _id: { $in: zoneIds } })) !== zoneIds.length) return res.status(400).json({ success: false, message: 'One of those zones no longer exists.' });
      if (!(await allZonesAllowed(req, zoneIds))) return res.status(403).json({ success: false, message: 'You do not manage one of those zones.' });
      ivr.zoneId = zoneIds[0];
      ivr.zoneIds = zoneIds; // calls already assigned to it are seen by the admin of every one of these zones
    }
    if (req.body.isActive !== undefined) ivr.isActive = req.body.isActive !== false;
    if (req.body.adminId !== undefined || req.body.zoneIds !== undefined || req.body.zoneId !== undefined) {
      const wanted = req.body.adminId !== undefined ? req.body.adminId : ivr.adminId;
      const adminCheck = await checkLineAdmin(wanted, zonesOf(ivr));
      if (adminCheck.error) return res.status(adminCheck.error[0]).json({ success: false, message: adminCheck.error[1] });
      ivr.adminId = adminCheck.value;
    }

    await ivr.save();
    res.json({ success: true, message: 'Saved.' });
  } catch (error) {
    console.error('[IVR] updateAgent error:', error);
    res.status(500).json({ success: false, message: 'Could not save. Please try again.' });
  }
};

/** DELETE /api/admin/crm/ivr/:id — the calls and people on it go back to nobody */
const deleteAgent = async (req, res) => {
  try {
    const ivr = await IvrNumber.findById(req.params.id).lean();
    if (!ivr) return res.status(404).json({ success: false, message: 'Not found' });
    if (!(await anyZoneAllowed(req, zonesOf(ivr)))) return res.status(403).json({ success: false, message: 'You do not manage that zone.' });

    const [users, vendors, calls] = await Promise.all([
      User.updateMany({ 'crm.ivrAgentId': ivr._id }, { $set: { 'crm.ivrAgentId': null } }),
      Vendor.updateMany({ 'crm.ivrAgentId': ivr._id }, { $set: { 'crm.ivrAgentId': null } }),
      CallPlan.updateMany({ ivrAgentId: ivr._id }, { $set: { ivrAgentId: null } })
    ]);
    await IvrNumber.deleteOne({ _id: ivr._id });
    const freed = (users.modifiedCount || 0) + (vendors.modifiedCount || 0);
    const unassigned = calls.modifiedCount || 0;
    res.json({
      success: true,
      message: `${ivr.name} removed.${unassigned ? ` ${unassigned} call(s) are unassigned again.` : ''}${freed ? ` ${freed} person(s) no longer have it as their default.` : ''}`
    });
  } catch (error) {
    console.error('[IVR] deleteAgent error:', error);
    res.status(500).json({ success: false, message: 'Could not remove it. Please try again.' });
  }
};

/** An active number this admin may use, or the reason it cannot be used. */
const usableNumber = async (req, id) => {
  const ivr = await IvrNumber.findById(id).select('name zoneId zoneIds isActive').lean();
  if (!ivr) return { error: [404, 'That IVR number no longer exists.'] };
  if (ivr.isActive === false) return { error: [400, 'That IVR number is switched off.'] };
  if (!(await anyZoneAllowed(req, zonesOf(ivr)))) return { error: [403, 'You do not manage that zone.'] };
  return { ivr };
};

/** POST /api/admin/crm/people/assign-ivr — the default number of the users ticked in the list */
const assignPeople = async (req, res) => {
  try {
    const ids = (Array.isArray(req.body.userIds) ? req.body.userIds : []).map(OID).filter(Boolean);
    if (!ids.length) return res.status(400).json({ success: false, message: 'Pick at least one person.' });
    if (ids.length > 2000) return res.status(400).json({ success: false, message: 'Pick at most 2000 people at a time.' });

    const ivrId = OID(req.body.ivrAgentId);
    if (ivrId) {
      const { error } = await usableNumber(req, ivrId);
      if (error) return res.status(error[0]).json({ success: false, message: error[1] });
    }

    const reach = addScope({ _id: { $in: ids } }, await getCityOnlyFilter(req.user));
    const allowed = await User.find(reach).select('_id').lean();
    if (!allowed.length) return res.status(400).json({ success: false, message: 'None of the people you picked are yours to change.' });

    const allowedIds = allowed.map((u) => u._id);
    // A number picked here by hand always wins over GPS; clearing it (ivrId = null) resets that, so a
    // later GPS zone change can assign one again on its own.
    await User.updateMany({ _id: { $in: allowedIds } }, { $set: { 'crm.ivrAgentId': ivrId, 'crm.ivrAgentSource': ivrId ? 'manual' : null } });
    const moved = (await moveOpenCalls('user', allowedIds, ivrId)).modifiedCount || 0;
    const skipped = ids.length - allowed.length;
    res.json({
      success: true,
      message: ivrId
        ? `${allowed.length} person(s) now on this number${moved ? `, and ${moved} call(s) still to make moved to it` : ''}.${skipped ? ` ${skipped} skipped (not yours).` : ''}`
        : `${allowed.length} person(s) no longer have a default number.`,
      data: { assigned: allowed.length, skipped, movedCalls: moved }
    });
  } catch (error) {
    console.error('[IVR] assignPeople error:', error);
    res.status(500).json({ success: false, message: 'Could not assign them. Please try again.' });
  }
};

/** POST /api/admin/crm/vendors/assign-ivr — the same, for vendors */
const assignVendors = async (req, res) => {
  try {
    const ids = (Array.isArray(req.body.vendorIds) ? req.body.vendorIds : []).map(OID).filter(Boolean);
    if (!ids.length) return res.status(400).json({ success: false, message: 'Pick at least one vendor.' });
    if (ids.length > 2000) return res.status(400).json({ success: false, message: 'Pick at most 2000 vendors at a time.' });

    const ivrId = OID(req.body.ivrAgentId);
    if (ivrId) {
      const { error } = await usableNumber(req, ivrId);
      if (error) return res.status(error[0]).json({ success: false, message: error[1] });
    }

    const reach = addScope({ _id: { $in: ids } }, await getVendorQueryFilter(req.user));
    const allowed = await Vendor.find(reach).select('_id').lean();
    if (!allowed.length) return res.status(400).json({ success: false, message: 'None of the vendors you picked are yours to change.' });

    const allowedIds = allowed.map((v) => v._id);
    await Vendor.updateMany({ _id: { $in: allowedIds } }, { $set: { 'crm.ivrAgentId': ivrId } });
    const moved = (await moveOpenCalls('vendor', allowedIds, ivrId)).modifiedCount || 0;
    const skipped = ids.length - allowed.length;
    res.json({
      success: true,
      message: ivrId
        ? `${allowed.length} vendor(s) now on this number${moved ? `, and ${moved} call(s) still to make moved to it` : ''}.${skipped ? ` ${skipped} skipped (not yours).` : ''}`
        : `${allowed.length} vendor(s) no longer have a default number.`,
      data: { assigned: allowed.length, skipped, movedCalls: moved }
    });
  } catch (error) {
    console.error('[IVR] assignVendors error:', error);
    res.status(500).json({ success: false, message: 'Could not assign them. Please try again.' });
  }
};

/**
 * Ring an IVR agent first, then connect the customer/vendor (BulkSMSPlans makeACall, dial = Agent).
 *
 * The agent is the IVR number passed in the body (Today's Calls hands over the call's own number),
 * else the person's default IVR number. Scope of the person is already checked by the route's
 * customerInScope / vendorInScope; usableNumber checks the admin may use that IVR number.
 */
const callViaIvr = (subjectType) => async (req, res) => {
  try {
    const Subject = subjectType === 'vendor' ? Vendor : User;
    const who = subjectType === 'vendor' ? 'vendor' : 'person';
    if (!callProviderConfigured()) return res.status(503).json({ success: false, message: 'IVR calling is not configured on the server.' });

    const subject = await Subject.findById(req.params.id).select('phone crm.ivrAgentId').lean();
    if (!subject) return res.status(404).json({ success: false, message: `This ${who} was not found.` });
    if (!subject.phone) return res.status(409).json({ success: false, message: `This ${who} does not have a phone number.` });

    const ivrId = OID(req.body?.ivrAgentId) || subject.crm?.ivrAgentId || null;
    if (!ivrId) return res.status(409).json({ success: false, code: 'NO_IVR_AGENT', message: `Assign an IVR number to this ${who} first, so the agent is rung before the customer.` });

    const { error } = await usableNumber(req, ivrId);
    if (error) return res.status(error[0]).json({ success: false, message: error[1] });

    const [agent, settings] = await Promise.all([
      IvrNumber.findById(ivrId).select('name number').lean(),
      Settings.findOne({ type: 'global' }).select('numberMaskingIvrNumber').lean()
    ]);

    const result = await initiateMaskedCall({
      settings,
      customerPhone: subject.phone,
      professionalPhone: agent.number,
      firstDial: 'agent'
    });
    res.json({
      success: true,
      initiated: true,
      message: `Call started. ${agent.name} (${agent.number}) rings first; the ${subjectType === 'vendor' ? 'vendor' : 'customer'} is connected after that.`,
      agent: { _id: agent._id, name: agent.name, number: agent.number },
      providerCallId: result.providerCallId
    });
  } catch (error) {
    console.error('[IVR] callViaIvr error:', error.message);
    const status = error.code === 'MASKING_NOT_CONFIGURED' || error.code === 'MASKING_IVR_NOT_CONFIGURED' ? 503 : 502;
    res.status(status).json({ success: false, code: error.code || 'CALL_PROVIDER_ERROR', message: error.message || 'Could not start the call.' });
  }
};

const callPerson = callViaIvr('user');
const callVendor = callViaIvr('vendor');

module.exports = { listAgents, createAgent, updateAgent, deleteAgent, assignPeople, assignVendors, usableNumber, listZoneAdmins, linePeople, callPerson, callVendor };
