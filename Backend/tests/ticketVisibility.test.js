const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Internal vs public tickets, and what each kind of admin / user / vendor gets to see.
 *   public   = the user or vendor sees it (+ its zone admins + whoever it is assigned to)
 *   internal = staff only: just the admin it is assigned to (and the Super Admin)
 */
const admin = require('../controllers/adminControllers/adminSupportController');
const userApp = require('../controllers/userControllers/userSupportController');
const vendorApp = require('../controllers/vendorControllers/vendorSupportController');
const Ticket = require('../models/Ticket');
const Admin = require('../models/Admin');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Zone = require('../models/Zone');

let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, { params = {}, body = {}, query = {}, user } = {}) => { const r = res(); await fn({ params, body, query, user }, r); return r; };

test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'ticket-visibility-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('internal tickets reach only the assigned admin; public ones also reach the user / vendor and the zone', async () => {
  const poly = (x) => ({ type: 'Polygon', coordinates: [[[x, 22], [x + 1, 22], [x + 1, 23], [x, 23], [x, 22]]] });
  const indore = await Zone.create({ name: 'Indore', coordinates: poly(75) });
  const gondia = await Zone.create({ name: 'Gondia', coordinates: poly(80) });
  const mk = (name, extra) => Admin.create({ name, email: `${name.toLowerCase()}@x.com`, password: 'x123456', isActive: true, ...extra });
  const boss = await mk('Boss', { role: 'SUPER_ADMIN' });
  const indoreAdmin = await mk('IndoreAdmin', { role: 'ZONE_ADMIN', assignedZones: [indore._id] });
  const gondiaAdmin = await mk('GondiaAdmin', { role: 'ZONE_ADMIN', assignedZones: [gondia._id] });
  const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
  const vendor = await Vendor.create({ name: 'Ramesh', phone: ph(), approvalStatus: 'approved', isActive: true, zoneId: indore._id, zoneIds: [indore._id] });
  const customer = await User.create({ name: 'Priya', phone: ph(), isActive: true, crm: { zoneId: indore._id } });

  const asBoss = { id: boss._id, _id: boss._id, role: 'SUPER_ADMIN', name: 'Boss' };
  const asIndore = { id: indoreAdmin._id, _id: indoreAdmin._id, role: 'ZONE_ADMIN', assignedZones: [indore._id], name: 'IndoreAdmin' };
  const asGondia = { id: gondiaAdmin._id, _id: gondiaAdmin._id, role: 'ZONE_ADMIN', assignedZones: [gondia._id], name: 'GondiaAdmin' };

  // internal ticket about the vendor, assigned to Indore's admin
  const internal = await call(admin.createTicketForUser, { user: asBoss, body: { recipientType: 'vendor', vendorIds: [vendor._id], visibility: 'internal', assignedTo: indoreAdmin._id, subject: 'Check documents', message: 'Verify the GST certificate' } });
  assert.strictEqual(internal.statusCode, 201, JSON.stringify(internal.body));
  // an internal ticket without an assignee is refused (nobody would ever see it)
  const orphan = await call(admin.createTicketForUser, { user: asBoss, body: { recipientType: 'vendor', vendorIds: [vendor._id], visibility: 'internal', subject: 'x', message: 'y' } });
  assert.strictEqual(orphan.statusCode, 400);
  // public ticket about the user, assigned to Indore's admin
  const pub = await call(admin.createTicketForUser, { user: asBoss, body: { recipientType: 'user', userIds: [customer._id], visibility: 'public', assignedTo: indoreAdmin._id, subject: 'About your booking', message: 'Please confirm the date' } });
  assert.strictEqual(pub.statusCode, 201, JSON.stringify(pub.body));
  // public ticket about the vendor in Indore, assigned to nobody
  const pubVendor = await call(admin.createTicketForUser, { user: asBoss, body: { recipientType: 'vendor', vendorIds: [vendor._id], subject: 'Welcome', message: 'Hello' } });
  assert.strictEqual(pubVendor.statusCode, 201, JSON.stringify(pubVendor.body));

  const tInternal = await Ticket.findOne({ subject: 'Check documents' });
  const tPublicUser = await Ticket.findOne({ subject: 'About your booking' });
  const tPublicVendor = await Ticket.findOne({ subject: 'Welcome' });
  assert.strictEqual(tInternal.visibility, 'internal');
  assert.strictEqual(tInternal.creatorRole, 'vendor');
  assert.strictEqual(String(tInternal.zoneId), String(indore._id));

  const ids = async (user, query = {}) => (await call(admin.getAllTickets, { user, query })).body.data.map((t) => String(t._id));
  const bossSees = await ids(asBoss);
  assert.ok([tInternal, tPublicUser, tPublicVendor].every((t) => bossSees.includes(String(t._id))), 'Super Admin sees everything');

  const indoreSees = await ids(asIndore);
  assert.ok(indoreSees.includes(String(tInternal._id)), 'the assigned zone admin sees the internal ticket');
  assert.ok(indoreSees.includes(String(tPublicUser._id)) && indoreSees.includes(String(tPublicVendor._id)), 'and the public tickets of their zone');

  const gondiaSees = await ids(asGondia);
  assert.ok(!gondiaSees.includes(String(tInternal._id)), 'another zone admin never sees an internal ticket');
  assert.ok(!gondiaSees.includes(String(tPublicVendor._id)), 'nor the public tickets of another zone');

  // a different zone's admin can still be given an internal ticket: assigned tickets are theirs
  await call(admin.assignTicket, { user: asBoss, params: { id: tInternal._id }, body: { adminId: gondiaAdmin._id } });
  assert.ok((await ids(asGondia)).includes(String(tInternal._id)), 'assigning it to them makes it theirs');
  assert.ok(!(await ids(asIndore)).includes(String(tInternal._id)), 'and it leaves the previous admin');
  const blocked = await call(admin.getTicketDetails, { user: asIndore, params: { id: tInternal._id } });
  assert.strictEqual(blocked.statusCode, 404, 'opening it by id is refused too');

  // the filter
  assert.deepStrictEqual((await ids(asBoss, { visibility: 'internal' })), [String(tInternal._id)]);
  assert.ok(!(await ids(asBoss, { visibility: 'public' })).includes(String(tInternal._id)));

  // what the vendor / the user get in their own apps
  const vendorList = await call(vendorApp.getMyTickets, { user: { id: vendor._id, role: 'vendor' } });
  const vendorSees = vendorList.body.data.map((t) => String(t._id));
  assert.ok(vendorSees.includes(String(tPublicVendor._id)), 'the vendor sees the public ticket');
  assert.ok(!vendorSees.includes(String(tInternal._id)), 'and never the internal one');
  // Search Details: the tickets about this vendor, as each admin is allowed to see them
  const crm = require('../controllers/adminControllers/crmPeopleController');
  const sd = async (user) => (await call(crm.searchDetails, { user, query: { phone: vendor.phone } })).body.data.find((r) => r.type === 'vendor');
  const bossView = await sd(asBoss);
  assert.strictEqual(bossView.tickets.total, 2, 'Super Admin: the vendor public ticket and the internal one (the other public ticket is about the customer)');
  assert.ok(bossView.tickets.items.some((t) => t.visibility === 'internal' && t.assignedTo === 'GondiaAdmin'));
  assert.strictEqual(await sd(asGondia), undefined, 'a zone admin cannot even look up a vendor of another zone');
  const indoreView = await sd(asIndore);
  assert.deepStrictEqual(indoreView.tickets.items.map((t) => t.subject), ['Welcome'], 'the vendor zone admin sees the public ticket, not the internal one that moved to another admin');
  const userList = await call(userApp.getMyTickets, { user: { id: customer._id } });
  assert.ok(userList.body.data.some((t) => String(t._id) === String(tPublicUser._id)), 'the user sees the public ticket');
});
