const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const ivr = require('../controllers/adminControllers/ivrController');
const crm = require('../controllers/adminControllers/crmPeopleController');
const IvrNumber = require('../models/IvrNumber');
const Admin = require('../models/Admin');
const User = require('../models/User');
const Zone = require('../models/Zone');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { params = {}, body = {}, query = {}, user } = {}) => { const r = res(); await fn({ params, body, query, user }, r); return r; };
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'ivr-zone-admin-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('a zone admin with their own IVR line sees only the users assigned to it', async () => {
  const poly = (x) => ({ type: 'Polygon', coordinates: [[[x, 22], [x + 1, 22], [x + 1, 23], [x, 23], [x, 22]]] });
  const indore = await Zone.create({ name: 'Indore', coordinates: poly(75) });
  const gondia = await Zone.create({ name: 'Gondia', coordinates: poly(80) });
  const mk = (name, extra) => Admin.create({ name, email: `${name.toLowerCase()}@x.com`, password: 'x123456', isActive: true, ...extra });
  const boss = await mk('Boss', { role: 'SUPER_ADMIN' });
  const harsh = await mk('Harsh', { role: 'ZONE_ADMIN', assignedZones: [indore._id] });
  const other = await mk('Other', { role: 'ZONE_ADMIN', assignedZones: [indore._id] });
  const gadmin = await mk('Gadmin', { role: 'ZONE_ADMIN', assignedZones: [gondia._id] });
  const asu = (a) => ({ id: a._id, _id: a._id, role: a.role, assignedZones: a.assignedZones, name: a.name });

  // agent numbers: validation of the linked admin
  const bad = await call(ivr.createAgent, { user: asu(boss), body: { name: 'Bad', number: '7000000001', zoneIds: [indore._id], adminId: gadmin._id } });
  assert.strictEqual(bad.statusCode, 400, 'an admin of another zone cannot own an Indore line');
  const l1 = await call(ivr.createAgent, { user: asu(boss), body: { name: 'Harsh line', number: '7879363299', zoneIds: [indore._id], adminId: harsh._id } });
  assert.strictEqual(l1.statusCode, 201, JSON.stringify(l1.body));
  const l2 = await call(ivr.createAgent, { user: asu(boss), body: { name: 'Other line', number: '7000000002', zoneIds: [indore._id], adminId: other._id } });
  assert.strictEqual(l2.statusCode, 201);

  const list = await call(ivr.listAgents, { user: asu(boss) });
  assert.strictEqual(list.body.data.find((a) => a.number === '7879363299').admin.name, 'Harsh', 'the panel shows which zone admin owns the number');
  const za = await call(ivr.listZoneAdmins, { user: asu(boss), query: { zoneIds: String(indore._id) } });
  assert.deepStrictEqual(za.body.data.map((a) => a.name).sort(), ['Harsh', 'Other']);

  // users in Indore (by crm zone); Super Admin assigns some to Harsh's line
  const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
  const users = [];
  for (let i = 0; i < 4; i += 1) users.push(await User.create({ name: `U${i}`, phone: ph(), isActive: true, crm: { zoneId: indore._id } }));
  const line1 = await IvrNumber.findOne({ number: '7879363299' });
  const a = await call(ivr.assignPeople, { user: asu(boss), body: { userIds: [users[0]._id, users[1]._id], ivrAgentId: line1._id } });
  assert.strictEqual(a.statusCode, 200, JSON.stringify(a.body));

  const names = async (admin) => (await call(crm.listPeople, { user: asu(admin), query: { limit: 50 } })).body.data.map((u) => u.name).sort();
  assert.deepStrictEqual(await names(harsh), ['U0', 'U1'], 'Harsh sees only his assigned users');
  assert.deepStrictEqual(await names(other), [], 'the other Indore admin has a line but nobody assigned yet');
  assert.strictEqual((await names(boss)).length, 4, 'Super Admin sees all');

  // the number's own list of assigned people, and the zone admin shown in the Super Admin's user list
  const who = await call(ivr.linePeople, { user: asu(boss), params: { id: line1._id } });
  assert.deepStrictEqual(who.body.data.users.map((u) => u.name).sort(), ['U0', 'U1']);
  const all = await call(crm.listPeople, { user: asu(boss), query: { limit: 50 } });
  const u0 = all.body.data.find((u) => u.name === 'U0');
  assert.strictEqual(u0.crm.assigned.admin, 'Harsh');
  assert.deepStrictEqual(u0.crm.assigned.zones, ['Indore']);

  // Search Details: assigned user is found (with the agent to call); an unassigned one is not
  const found = await call(crm.searchDetails, { user: asu(harsh), query: { phone: users[0].phone } });
  assert.strictEqual(found.body.data[0].doc?.crm?.ivrAgentId?.number || found.body.data[0].profile?.crm?.ivrAgentId?.number, '7879363299');
  const hidden = await call(crm.searchDetails, { user: asu(harsh), query: { phone: users[3].phone } });
  assert.strictEqual(hidden.body.data.length, 0, 'an unassigned user is not visible');

  // a zone admin without a line keeps the old zone view
  const plain = await mk('Plain', { role: 'ZONE_ADMIN', assignedZones: [gondia._id] });
  await User.create({ name: 'GU', phone: ph(), isActive: true, crm: { zoneId: gondia._id } });
  assert.deepStrictEqual(await names(plain), ['GU']);
});
