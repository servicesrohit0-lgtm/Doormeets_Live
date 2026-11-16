/** Resolve the effective instant-booking switch for a zone from global and legacy settings. */
const isInstantBookingEnabledForZone = (settings, zoneId, cityName = '') => {
  if (settings?.isInstantBookingEnabled === false) return false;
  const id = zoneId ? String(zoneId._id || zoneId.id || (typeof zoneId === 'string' ? zoneId : '')) : '';
  const name = String(cityName || (zoneId && typeof zoneId === 'object' ? zoneId.name : '') || '').trim();
  const overrides = settings?.instantBookingZoneSettings || [];

  if (overrides.length > 0) {
    const override = overrides.find((row) => {
      const rId = String(row.zoneId?._id || row.zoneId);
      if (id && rId === id) return true;
      const rName = row.zoneId?.name || '';
      if (name && rName && (new RegExp(`^${name}$`, 'i').test(rName) || rName.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(rName.toLowerCase()))) {
        return true;
      }
      return false;
    });
    if (override) return override.isEnabled === true;
    if (!id && !name) return false;
    if (id) return false; // In explicit overrides mode, an unmatched zone defaults to disabled
  }

  const allowList = (settings?.instantBookingZoneIds || []).map(String);
  if (allowList.length === 0) return true;
  return Boolean(id && allowList.includes(id));
};

module.exports = { isInstantBookingEnabledForZone };
