const test = require('node:test');
const assert = require('node:assert/strict');
const { isInstantBookingEnabledForZone } = require('../utils/instantBookingAvailability');

test('instant booking combines the global switch, zone overrides, and legacy zone allow-list', () => {
  const north = '65a000000000000000000001';
  const south = '65a000000000000000000002';

  assert.equal(isInstantBookingEnabledForZone({}, north), true, 'empty settings keep the existing all-zones default');
  assert.equal(isInstantBookingEnabledForZone({ isInstantBookingEnabled: false }, north), false, 'global switch disables every zone');
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneIds: [north] }, north), true);
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneIds: [north] }, south), false, 'legacy allow-list remains supported');
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneIds: [north], instantBookingZoneSettings: [{ zoneId: south, isEnabled: true }] }, south), true, 'explicit zone override takes precedence');
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneSettings: [{ zoneId: north, isEnabled: false }] }, north), false);
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneSettings: [{ zoneId: north, isEnabled: false }] }, null), false, 'a configured zone policy requires a resolved zone');
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneSettings: [{ zoneId: { _id: north, name: 'Indore' }, isEnabled: true }] }, null, 'Indore'), true, 'matches by city name when zone id is not resolved');
  assert.equal(isInstantBookingEnabledForZone({ instantBookingZoneSettings: [{ zoneId: { _id: north, name: 'Indore' }, isEnabled: true }] }, { _id: north, name: 'Indore' }), true, 'matches by zone object');
});
