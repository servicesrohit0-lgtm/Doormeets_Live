const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Panel activity in the admin log: a zone admin's opened pages and clicks are stored next to their
 * changes, the Super Admin can filter them, and the Super Admin's own panel use is not tracked.
 */

const Admin = require('../models/Admin');
const AdminActivity = require('../models/AdminActivity');
const Zone = require('../models/Zone');
require('../models/Role');
const { recordUiEvents, listActivity, people } = require('../controllers/adminControllers/activityLogController');

let mongod;

const call = async (fn, { body = {}, query = {}, user, headers = {} } = {}) => {
  const out = {};
  const res = { status(code) { out.statusCode = code; return res; }, json(b) { out.body = b; out.statusCode = out.statusCode || 200; return res; } };
  await fn({ body, query, user, headers: { 'user-agent': 'test-agent', ...headers }, ip: '10.0.0.1', socket: {} }, res);
  return out;
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'admin-ui-activity-test' });
});
test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});
test.beforeEach(async () => {
  await Promise.all([Admin.deleteMany({}), AdminActivity.deleteMany({})]);
});

const makeAdmins = async () => {
  const zoneAdmin = await Admin.create({ name: 'Ravi Zone', email: `ravi${Date.now()}@x.test`, password: 'Passw0rd!x', role: 'ZONE_ADMIN' });
  const superAdmin = await Admin.create({ name: 'Boss', email: `boss${Date.now()}@x.test`, password: 'Passw0rd!x', role: 'SUPER_ADMIN' });
  return { zoneAdmin, superAdmin };
};

test('a zone admin\'s opened pages and clicks are stored, with the page name and the clicked label', async () => {
  const { zoneAdmin } = await makeAdmins();
  const at = new Date(Date.now() - 3000).toISOString();
  const res = await call(recordUiEvents, {
    user: { id: String(zoneAdmin._id) },
    body: {
      events: [
        { type: 'view', path: '/admin/activity-logs', at },
        { type: 'click', path: '/admin/activity-logs', label: '  Export   CSV ', at },
        { type: 'click', path: '/admin/activity-logs', label: '   ' },          // no label: dropped
        { type: 'view', path: '/user/home' },                                    // not the admin panel: dropped
        { type: 'hack', path: '/admin/dashboard' }                               // unknown type: dropped
      ]
    }
  });
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.recorded, 2);

  const rows = await AdminActivity.find({}).sort({ kind: -1 }).lean();
  const view = rows.find((r) => r.kind === 'view');
  const click = rows.find((r) => r.kind === 'click');
  assert.strictEqual(view.method, 'VIEW');
  assert.strictEqual(view.pageTitle, 'Activity Logs', 'the catalog page name is resolved from the route');
  assert.strictEqual(view.summary, 'Opened · Activity Logs');
  assert.strictEqual(click.target, 'Export CSV', 'whitespace in the label is tidied');
  assert.strictEqual(click.summary, 'Clicked "Export CSV" · Activity Logs');
  assert.strictEqual(click.adminName, 'Ravi Zone');
  assert.strictEqual(new Date(view.createdAt).toISOString(), at, 'the time the admin did it is kept');
});

test('the Super Admin\'s own panel use is not tracked', async () => {
  const { superAdmin } = await makeAdmins();
  const res = await call(recordUiEvents, { user: { id: String(superAdmin._id) }, body: { events: [{ type: 'view', path: '/admin/dashboard' }] } });
  assert.strictEqual(res.body.recorded, 0);
  assert.strictEqual(await AdminActivity.countDocuments({}), 0);
});

test('the Super Admin can filter the log by opened pages, clicks, changes and "zone admins only"', async () => {
  const { zoneAdmin, superAdmin } = await makeAdmins();
  await call(recordUiEvents, {
    user: { id: String(zoneAdmin._id) },
    body: { events: [{ type: 'view', path: '/admin/dashboard' }, { type: 'click', path: '/admin/dashboard', label: 'Refresh' }] }
  });
  // an API change by the zone admin (older rows have no kind at all) and one by the Super Admin
  await AdminActivity.collection.insertOne({ adminId: zoneAdmin._id, adminName: 'Ravi Zone', isSuperAdmin: false, method: 'DELETE', path: '/api/admin/promos/1', action: 'delete', summary: 'Delete · Promo Codes', outcome: 'done', createdAt: new Date() });
  await AdminActivity.create({ adminId: superAdmin._id, adminName: 'Boss', isSuperAdmin: true, method: 'PUT', path: '/api/admin/settings', action: 'configure', summary: 'Configure · Settings', outcome: 'done' });

  const list = async (query) => (await call(listActivity, { user: { id: String(superAdmin._id) }, query })).body;
  assert.strictEqual((await list({})).total, 4);
  assert.deepStrictEqual((await list({ kind: 'view' })).data.map((r) => r.summary), ['Opened · Dashboard']);
  assert.deepStrictEqual((await list({ kind: 'click' })).data.map((r) => r.target), ['Refresh']);
  assert.strictEqual((await list({ kind: 'change' })).total, 2, 'changes include older rows that have no kind');
  assert.strictEqual((await list({ kind: 'change', action: 'delete' })).total, 1);
  assert.strictEqual((await list({ who: 'others' })).total, 3, 'the Super Admin\'s own change is left out');
  assert.strictEqual((await list({ q: 'Refresh' })).total, 1, 'search finds the clicked label');
});

test('the admin list shows every zone admin (also with no activity yet) with their counts, never Super Admins', async () => {
  const zone = await Zone.create({ name: `Indore ${Date.now()}`, coordinates: { type: 'Polygon', coordinates: [[[75.8, 22.7], [75.9, 22.7], [75.9, 22.8], [75.8, 22.7]]] } });
  const { zoneAdmin, superAdmin } = await makeAdmins();
  await Admin.updateOne({ _id: zoneAdmin._id }, { $set: { name: 'harsh', assignedZones: [zone._id] } });
  const idle = await Admin.create({ name: 'Idle Admin', email: `idle${Date.now()}@x.test`, password: 'Passw0rd!x', role: 'ZONE_ADMIN' });
  await call(recordUiEvents, {
    user: { id: String(zoneAdmin._id) },
    body: { events: [{ type: 'view', path: '/admin/dashboard' }, { type: 'click', path: '/admin/dashboard', label: 'Refresh' }, { type: 'click', path: '/admin/dashboard', label: 'Export' }] }
  });

  const res = await call(people, { user: { id: String(superAdmin._id) } });
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  const names = res.body.data.map((a) => a.name);
  assert.ok(!names.includes('Boss'), 'Super Admins are not listed');
  assert.deepStrictEqual(names.slice(0, 2).sort(), ['Idle Admin', 'harsh'].sort());
  const harsh = res.body.data.find((a) => a.name === 'harsh');
  assert.strictEqual(res.body.data[0].name, 'harsh', 'the most recently active admin comes first');
  assert.deepStrictEqual(harsh.counts, { total: 3, views: 1, clicks: 2, changes: 0 });
  assert.deepStrictEqual(harsh.zones, [zone.name]);
  assert.ok(harsh.lastActiveAt);
  const idleRow = res.body.data.find((a) => String(a._id) === String(idle._id));
  assert.strictEqual(idleRow.counts.total, 0);
  assert.strictEqual(idleRow.lastActiveAt, null);
});

test('a settings save is named after the part of Settings that was changed, not the first page of the API rule', () => {
  const { describe } = require('../utils/adminAccess/activityLog');
  const d = describe('PUT', '/api/admin/settings', { loginReminderEnabled: true, loginReminderIntervalSeconds: 30 });
  assert.strictEqual(d.summary, 'Changed settings · Login Reminder');
  assert.strictEqual(d.pageTitle, 'Settings › Login Reminder');
  assert.strictEqual(describe('PUT', '/api/admin/settings', { slotsStartTime: '09:00 AM', numberMaskingEnabled: false }).summary, 'Changed settings · Booking Slots, Number Masking');
});
