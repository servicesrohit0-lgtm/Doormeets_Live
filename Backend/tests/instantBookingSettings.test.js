const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Settings = require('../models/Settings');
const Zone = require('../models/Zone');
const { updateSettings } = require('../controllers/adminControllers/settingsController');

let mongod;
let north;
let south;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'instant-zone-settings-test' });
  const polygon = { type: 'Polygon', coordinates: [[[75, 22], [76, 22], [76, 23], [75, 23], [75, 22]]] };
  north = await Zone.create({ name: 'North Zone', coordinates: polygon });
  south = await Zone.create({ name: 'South Zone', coordinates: polygon });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

const saveSettings = async (body) => {
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(payload) { result.body = payload; return this; }
  };
  await updateSettings({ body, user: { role: 'SUPER_ADMIN' } }, res);
  return result;
};

test('instant booking zone overrides persist independently and partial saves preserve other zones', async () => {
  const first = await saveSettings({
    isInstantBookingEnabled: true,
    instantBookingZoneSettings: [
      { zoneId: String(north._id), isEnabled: true },
      { zoneId: String(south._id), isEnabled: false }
    ]
  });
  assert.equal(first.statusCode, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.settings.instantBookingZoneSettings.map((row) => [String(row.zoneId), row.isEnabled]).sort(), [
    [String(north._id), true], [String(south._id), false]
  ].sort());

  const second = await saveSettings({ instantBookingZoneSettings: [{ zoneId: String(north._id), isEnabled: false }] });
  assert.equal(second.statusCode, 200, JSON.stringify(second.body));
  const saved = await Settings.findOne({ type: 'global' }).lean();
  assert.equal(saved.instantBookingZoneSettings.find((row) => String(row.zoneId) === String(north._id)).isEnabled, false);
  assert.equal(saved.instantBookingZoneSettings.find((row) => String(row.zoneId) === String(south._id)).isEnabled, false);
});

test('invalid instant booking zone settings are refused', async () => {
  const res = await saveSettings({ instantBookingZoneSettings: [{ zoneId: 'not-a-zone', isEnabled: false }] });
  assert.equal(res.statusCode, 400);
});
