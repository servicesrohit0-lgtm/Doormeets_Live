const User = require('../models/User');

/**
 * Given a user and a lat/lng (from a live GPS fix, or from the address they just set as default),
 * resolves and saves their zone, moves their IVR calling line to match, and leaves a history entry
 * — same behaviour whichever source triggered it. Never overrides a zone or IVR line an admin set
 * on purpose (crm.zoneSource / crm.ivrAgentSource === 'manual').
 *
 * `user` must already carry crm.zoneId, crm.zoneSource, crm.ivrAgentId, crm.ivrAgentSource.
 */
async function resolveUserZoneFromLocation(user, lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { changed: false, zoneId: user.crm?.zoneId || null };
  }
  if (user.crm?.zoneSource === 'manual') {
    return { changed: false, zoneId: user.crm?.zoneId || null };
  }

  const { findZoneByLocation } = require('../services/zoneService');
  const zone = await findZoneByLocation(lat, lng);
  if (!zone) {
    return { changed: false, zoneId: user.crm?.zoneId || null };
  }

  const changed = String(user.crm?.zoneId || '') !== String(zone._id);
  if (!changed) {
    return { changed: false, zoneId: zone._id, zoneName: zone.name };
  }

  const update = { 'crm.zoneId': zone._id, 'crm.zoneSource': 'auto', 'crm.changedAt': new Date() };

  if (user.crm?.ivrAgentSource !== 'manual') {
    const IvrNumber = require('../models/IvrNumber');
    const ivr = await IvrNumber.findOne({ $or: [{ zoneId: zone._id }, { zoneIds: zone._id }], isActive: { $ne: false } }).select('_id').lean();
    update['crm.ivrAgentId'] = ivr ? ivr._id : null;
    update['crm.ivrAgentSource'] = ivr ? 'auto' : null;

    const CallPlan = require('../models/CallPlan');
    const istDay = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    await CallPlan.updateMany(
      { subjectType: 'user', subjectId: user._id, status: 'pending', dayKey: { $gte: istDay } },
      { $set: { ivrAgentId: ivr ? ivr._id : null } }
    );
  }

  await User.updateOne({ _id: user._id }, { $set: update });

  const Zone = require('../models/Zone');
  const oldZone = user.crm?.zoneId ? await Zone.findById(user.crm.zoneId).select('name').lean() : null;
  require('./crmHistory').record({
    userId: user._id,
    admin: { name: 'GPS (auto)' },
    kind: 'updated',
    changes: [{ field: 'crm.zoneId', label: 'Zone', from: oldZone?.name || '', to: zone.name }]
  });

  return { changed: true, zoneId: zone._id, zoneName: zone.name };
}

module.exports = { resolveUserZoneFromLocation };
