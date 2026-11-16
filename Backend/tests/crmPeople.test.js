const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * Customer-support lists (Admin > Users / Customers), end to end: the real routes mounted the way
 * server.js mounts them, behind the real login middleware and the real permission guard, against an
 * in-memory MongoDB. Covers which list a person lands in, the Excel upload, tags, and zone scoping.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-crm';
const { generateAccessToken } = require('../utils/tokenService');
const { adminAccessGuard, invalidateRoleCache } = require('../utils/adminAccess/guard');
const { sanitizePermissions, applyRoleToAdmin } = require('../utils/adminAccess/roleService');
const Admin = require('../models/Admin');
const Role = require('../models/Role');
const Zone = require('../models/Zone');
const User = require('../models/User');
const Booking = require('../models/Booking');
const Category = require('../models/Category');
const CrmTag = require('../models/CrmTag');

let mongod;
let app;
const W = {};
const square = (lng, lat) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.2, lat], [lng + 0.2, lat + 0.2], [lng, lat + 0.2], [lng, lat]]] });

const get = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
const post = (token, url, body) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
const put = (token, url, body) => request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);
const names = (res) => res.body.data.map((p) => p.name).sort();

const makeBooking = (tag, user, zone, status) => Booking.collection.insertOne({
  bookingNumber: `BK-${tag}`, userId: user._id, zoneId: zone._id, status,
  serviceCategory: 'Electrician', serviceName: 'Fan fitting', finalAmount: 1500, totalAmount: 1500,
  paymentStatus: 'paid', scheduledDate: new Date(), createdAt: new Date(), updatedAt: new Date()
});

/** A one-sheet .xlsx in memory, first row the headings. */
const sheetBuffer = async (rows) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Users');
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const upload = (token, buf, mode, name = 'list.xlsx', fields = {}) => {
  const r = request(app).post(`/api/admin/crm/people/import?mode=${mode}`).set('Authorization', `Bearer ${token}`);
  Object.entries(fields).forEach(([k, v]) => r.field(k, String(v)));
  return r.attach('file', buf, name);
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'crm-people-test' });

  app = express();
  app.use(express.json());
  app.use(adminAccessGuard);
  app.use('/api/admin/crm', require('../routes/admin-routes/crm.routes'));

  W.indore = await Zone.create({ name: 'Indore', coordinates: square(75.7, 22.6) });
  W.dewas = await Zone.create({ name: 'Dewas', coordinates: square(76.0, 22.9) });
  W.electrician = await Category.create({ title: 'Electrician', slug: 'electrician', status: 'active', zoneIds: [W.indore._id] });
  W.plumber = await Category.create({ title: 'Plumber', slug: 'plumber', status: 'active', zoneIds: [W.dewas._id] });
  W.global = await Category.create({ title: 'Cleaning', slug: 'cleaning', status: 'active', zoneIds: [] });

  // a person per case: never booked / booked but not finished / finished
  const person = (name, phone, extra = {}) => User.create({ name, phone, isActive: true, ...extra });
  W.lead = await person('Lead Only', '9000000001', { crm: { zoneId: W.indore._id, source: 'admin' } });
  W.pending = await person('Booked Not Done', '9000000002', { crm: { zoneId: W.indore._id } });
  W.customer = await person('Real Customer', '9000000003', { crm: { zoneId: W.indore._id } });
  W.dewasLead = await person('Dewas Lead', '9000000004', { crm: { zoneId: W.dewas._id, source: 'import' } });
  await makeBooking('PEND', W.pending, W.indore, 'accepted');
  await makeBooking('DONE', W.customer, W.indore, 'completed');

  const boss = await Admin.create({ name: 'Boss', email: 'boss@crm.test', password: 'Passw0rd!x', role: 'SUPER_ADMIN' });
  W.boss = generateAccessToken({ userId: String(boss._id), role: 'ADMIN' });

  const role = await Role.create({
    name: 'Indore Support', code: 'INDORE_SUPPORT', zoneScope: 'assigned', zones: [W.indore._id],
    permissions: sanitizePermissions([
      { page: 'users_all', actions: ['view', 'create', 'edit', 'delete', 'export'] },
      { page: 'users_customers', actions: ['view', 'edit', 'export'] },
      { page: 'crm_logs', actions: ['view'] },
      { page: 'call_plan', actions: ['view', 'create', 'edit'] },
      { page: 'vendor_signups', actions: ['view', 'edit'] },
      { page: 'vendor_active', actions: ['view'] }
    ])
  });
  const za = applyRoleToAdmin(new Admin({ name: 'Indore Support', email: 'za@crm.test', password: 'Passw0rd!x', role: 'ZONE_ADMIN' }), role);
  za.assignedZones = [W.indore._id];
  await za.save();
  W.za = generateAccessToken({ userId: String(za._id), role: 'ADMIN' });

  const viewRole = await Role.create({
    name: 'Read Only', code: 'READ_ONLY', zoneScope: 'all',
    permissions: sanitizePermissions([{ page: 'users_all', actions: ['view'] }])
  });
  const ro = applyRoleToAdmin(new Admin({ name: 'Read Only', email: 'ro@crm.test', password: 'Passw0rd!x', role: 'ZONE_ADMIN' }), viewRole);
  await ro.save();
  W.readOnly = generateAccessToken({ userId: String(ro._id), role: 'ADMIN' });
  invalidateRoleCache();
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

// ── which list a person lands in ─────────────────────────────────────────────

test('Users = nobody finished a job for them; Customers = at least one completed booking', async () => {
  const users = await get(W.boss, '/api/admin/crm/people?segment=users&limit=50');
  assert.strictEqual(users.status, 200, JSON.stringify(users.body));
  assert.deepStrictEqual(names(users), ['Booked Not Done', 'Dewas Lead', 'Lead Only'],
    'a booking that is only accepted does not make someone a customer');

  const customers = await get(W.boss, '/api/admin/crm/people?segment=customers&limit=50');
  assert.deepStrictEqual(names(customers), ['Real Customer']);

  const stats = await get(W.boss, '/api/admin/crm/people/stats');
  assert.deepStrictEqual(stats.body.data, { users: 3, customers: 1 });
});

test('finishing the booking moves that person to Customers on its own', async () => {
  await Booking.collection.updateOne({ bookingNumber: 'BK-PEND' }, { $set: { status: 'completed' } });
  const customers = await get(W.boss, '/api/admin/crm/people?segment=customers&limit=50');
  assert.ok(names(customers).includes('Booked Not Done'), 'moved without anything being re-saved');
  const users = await get(W.boss, '/api/admin/crm/people?segment=users&limit=50');
  assert.ok(!names(users).includes('Booked Not Done'));
  await Booking.collection.updateOne({ bookingNumber: 'BK-PEND' }, { $set: { status: 'accepted' } });
});

test('a customer row carries their booking count and what they spent', async () => {
  const res = await get(W.boss, '/api/admin/crm/people?segment=customers&limit=50');
  const row = res.body.data.find((p) => p.name === 'Real Customer');
  assert.strictEqual(row.stats.completedBookings, 1);
  assert.strictEqual(row.stats.totalSpent, 1500);
  assert.ok(row.stats.lastBookingAt, 'last booking date is shown');
});

// ── adding people ────────────────────────────────────────────────────────────

test('adding a person keeps every support detail, and the number cannot be used twice', async () => {
  const tag = await post(W.boss, '/api/admin/crm/tags', { name: 'Call back', kind: 'tag' });
  const hot = await post(W.boss, '/api/admin/crm/tags', { name: 'Hot', kind: 'priority' });
  assert.strictEqual(tag.status, 201);

  const made = await post(W.boss, '/api/admin/crm/people', {
    name: 'Ramesh Sharma', phone: '+91 98765 43210', altPhone: '9123456780', email: 'ramesh@x.test',
    zoneId: String(W.indore._id), serviceRequirements: [String(W.electrician._id)],
    tags: [tag.body.data._id], priority: hot.body.data._id,
    followUpDate: '2026-12-25', note: 'Wants a quote for 2 rooms'
  });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));

  const res = await get(W.boss, '/api/admin/crm/people?segment=users&search=9876543210');
  const row = res.body.data[0];
  assert.strictEqual(row.phone, '9876543210', '+91 and spaces are stripped');
  assert.strictEqual(row.crm.altPhone, '9123456780');
  assert.strictEqual(row.crm.note, 'Wants a quote for 2 rooms');
  assert.strictEqual(row.crm.priority.name, 'Hot');
  assert.deepStrictEqual(row.crm.tags.map((t) => t.name), ['Call back']);
  assert.strictEqual(row.crm.zone.name, 'Indore');
  assert.deepStrictEqual(row.crm.serviceRequirements.map((s) => s.title), ['Electrician']);
  assert.strictEqual(row.crm.source, 'admin');

  const again = await post(W.boss, '/api/admin/crm/people', { name: 'Someone Else', phone: '9876543210' });
  assert.strictEqual(again.status, 409, 'the same number cannot be added twice');
  assert.match(again.body.message, /Ramesh Sharma/);
});

test('a bad number is refused', async () => {
  for (const phone of ['12345', '1234567890', '']) {
    const res = await post(W.boss, '/api/admin/crm/people', { name: 'X', phone });
    assert.strictEqual(res.status, 400, `phone "${phone}" must be refused`);
  }
});

test('the call button remembers when support rang', async () => {
  const before = await get(W.boss, `/api/admin/crm/people?segment=users&search=9000000001`);
  assert.strictEqual(before.body.data[0].crm.lastContactedAt, null);
  const res = await post(W.boss, `/api/admin/crm/people/${W.lead._id}/contacted`, { note: 'No answer, try evening' });
  assert.strictEqual(res.status, 200);
  const after = await get(W.boss, `/api/admin/crm/people?segment=users&search=9000000001`);
  assert.ok(after.body.data[0].crm.lastContactedAt);
  assert.strictEqual(after.body.data[0].crm.note, 'No answer, try evening');
});

// ── filters ──────────────────────────────────────────────────────────────────

test('the list can be narrowed down by zone, priority, service and who added them', async () => {
  const byZone = await get(W.boss, `/api/admin/crm/people?segment=users&zoneId=${W.dewas._id}&limit=50`);
  assert.deepStrictEqual(names(byZone), ['Dewas Lead']);

  const bySource = await get(W.boss, '/api/admin/crm/people?segment=users&source=import&limit=50');
  assert.deepStrictEqual(names(bySource), ['Dewas Lead']);

  const byService = await get(W.boss, `/api/admin/crm/people?segment=users&service=${W.electrician._id}&limit=50`);
  assert.deepStrictEqual(names(byService), ['Ramesh Sharma']);

  const never = await get(W.boss, '/api/admin/crm/people?segment=users&neverContacted=true&limit=50');
  assert.ok(!names(never).includes('Lead Only'), 'the one we called drops out of "never called"');
});

test('the services offered follow the zone that was picked', async () => {
  const indore = await get(W.boss, `/api/admin/crm/zone-services?zoneId=${W.indore._id}`);
  const titles = indore.body.data.map((s) => s.title).sort();
  assert.deepStrictEqual(titles, ['Cleaning', 'Electrician'], 'zone services plus the ones sold everywhere');
  const all = await get(W.boss, '/api/admin/crm/zone-services');
  assert.strictEqual(all.body.data.length, 3, 'no zone picked = every service');
});

// ── Excel upload ─────────────────────────────────────────────────────────────

test('the Excel preview changes nothing and says what would happen', async () => {
  const buf = await sheetBuffer([
    ['Name', 'Phone', 'Alternate Number', 'Zone', 'Service Requirement', 'Tags', 'Priority', 'Follow-up Date', 'Note'],
    ['Sunita Verma', '9811111111', '9822222222', 'Indore', 'Electrician, Cleaning', 'Interested', 'Warm', '25/12/2026', 'Needs an evening slot'],
    ['Lead Only', '9000000001', '', 'Indore', '', 'Repeat', '', '', 'Updated by the sheet'],
    ['No Number', '', '', '', '', '', '', '', ''],
    ['Bad Phone', '12345', '', '', '', '', '', '', ''],
    ['Twice', '9833333333', '', '', '', '', '', '', ''],
    ['Twice Again', '9833333333', '', '', '', '', '', '', '']
  ]);

  const res = await upload(W.boss, buf, 'preview');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  const s = res.body.data.summary;
  assert.strictEqual(s.rows, 6);
  assert.strictEqual(s.create, 2, 'Sunita and the first "Twice"');
  assert.strictEqual(s.update, 1, 'Lead Only is already on the list');
  assert.strictEqual(s.skip, 3, 'no number, bad number, and the repeated number');
  assert.deepStrictEqual(s.newTags.sort(), ['Interested', 'Repeat']);
  assert.deepStrictEqual(s.newPriorities, ['Warm']);

  assert.strictEqual(await User.countDocuments({ phone: '9811111111' }), 0, 'the preview saves nothing');
  const problems = res.body.data.problemRows.map((p) => p.problems.join());
  assert.ok(problems.some((p) => /not a 10-digit/.test(p)));
  assert.ok(problems.some((p) => /same number is on line/.test(p)));
});

test('committing the same file adds, updates and makes the missing labels', async () => {
  const buf = await sheetBuffer([
    ['Name', 'Phone', 'Alternate Number', 'Zone', 'Service Requirement', 'Tags', 'Priority', 'Follow-up Date', 'Note'],
    ['Sunita Verma', '9811111111', '9822222222', 'Indore', 'Electrician, Cleaning', 'Interested', 'Warm', '25/12/2026', 'Needs an evening slot'],
    ['Lead Only', '9000000001', '', 'Indore', '', 'Repeat', '', '', 'Updated by the sheet']
  ]);
  const res = await upload(W.boss, buf, 'commit');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  assert.strictEqual(res.body.data.summary.created, 1);
  assert.strictEqual(res.body.data.summary.updated, 1);

  const added = await get(W.boss, '/api/admin/crm/people?segment=users&search=9811111111');
  const row = added.body.data[0];
  assert.strictEqual(row.name, 'Sunita Verma');
  assert.strictEqual(row.crm.altPhone, '9822222222');
  assert.strictEqual(row.crm.zone.name, 'Indore');
  assert.strictEqual(row.crm.priority.name, 'Warm');
  assert.deepStrictEqual(row.crm.serviceRequirements.map((s) => s.title).sort(), ['Cleaning', 'Electrician']);
  assert.strictEqual(new Date(row.crm.followUpDate).getDate(), 25, 'DD/MM/YYYY is read the Indian way');
  assert.strictEqual(new Date(row.crm.followUpDate).getMonth(), 11);
  assert.strictEqual(row.crm.source, 'import');

  const updated = await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000001');
  assert.strictEqual(updated.body.data[0].crm.note, 'Updated by the sheet', 'the row updated the person already on the list');
  assert.strictEqual(await User.countDocuments({ phone: '9000000001' }), 1, 'and did not add them a second time');

  assert.ok(await CrmTag.findOne({ name: 'Interested', kind: 'tag' }), 'the tag in the sheet was created');
  assert.ok(await CrmTag.findOne({ name: 'Warm', kind: 'priority' }));
});

test('a sheet without the Name and Phone headings is refused with an explanation', async () => {
  const buf = await sheetBuffer([['Customer', 'Contact Info'], ['A', 'B']]);
  const res = await upload(W.boss, buf, 'preview');
  assert.strictEqual(res.status, 400);
  assert.match(res.body.message, /Name/);
});

test('a CSV works the same way, and a .txt is turned away', async () => {
  const csv = Buffer.from('Name,Phone,Note\n"Gupta, Anil",9844444444,"Said: call after 6, not before"\n');
  const res = await upload(W.boss, csv, 'preview', 'list.csv');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 200));
  assert.strictEqual(res.body.data.summary.create, 1);
  assert.strictEqual(res.body.data.preview[0].name, 'Gupta, Anil', 'a comma inside quotes stays in the cell');

  const bad = await upload(W.boss, Buffer.from('hello'), 'preview', 'list.txt');
  assert.strictEqual(bad.status, 400);
});

test('the sample file and the export download as real spreadsheets', async () => {
  const tpl = await get(W.boss, '/api/admin/crm/people/template').buffer().parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.strictEqual(tpl.status, 200);
  assert.match(tpl.headers['content-disposition'], /template\.xlsx/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tpl.body);
  assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['Users', 'How to fill']);
  assert.strictEqual(wb.worksheets[0].getRow(1).getCell(1).value, 'Name*');

  const exp = await get(W.boss, '/api/admin/crm/people/export?segment=customers').buffer().parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.strictEqual(exp.status, 200);
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(exp.body);
  assert.strictEqual(wb2.worksheets[0].getRow(2).getCell(1).value, 'Real Customer');
});

// ── tags ─────────────────────────────────────────────────────────────────────

test('a tag is not duplicated by different letters, and deleting it clears it off people', async () => {
  const first = await post(W.boss, '/api/admin/crm/tags', { name: 'Wrong Number', kind: 'tag' });
  assert.strictEqual(first.status, 201);
  const same = await post(W.boss, '/api/admin/crm/tags', { name: 'wrong number', kind: 'tag' });
  assert.strictEqual(same.status, 200);
  assert.strictEqual(same.body.existed, true);
  assert.strictEqual(String(same.body.data._id), String(first.body.data._id));

  const id = first.body.data._id;
  await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { tags: [id] });
  const blocked = await request(app).delete(`/api/admin/crm/tags/${id}`).set('Authorization', `Bearer ${W.boss}`);
  assert.strictEqual(blocked.status, 409, 'a tag in use asks first');
  assert.strictEqual(blocked.body.inUse, 1);

  const forced = await request(app).delete(`/api/admin/crm/tags/${id}?force=true`).set('Authorization', `Bearer ${W.boss}`);
  assert.strictEqual(forced.status, 200);
  const after = await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000004');
  assert.deepStrictEqual(after.body.data[0].crm.tags, [], 'and is taken off the person');
});

// ── permissions and zones ────────────────────────────────────────────────────

test('a zone admin sees only their own zone, in both lists', async () => {
  const users = await get(W.za, '/api/admin/crm/people?segment=users&limit=50');
  assert.strictEqual(users.status, 200, JSON.stringify(users.body));
  assert.ok(!names(users).includes('Dewas Lead'), 'nobody from Dewas');
  assert.ok(names(users).includes('Lead Only'));

  const customers = await get(W.za, '/api/admin/crm/people?segment=customers&limit=50');
  assert.deepStrictEqual(names(customers), ['Real Customer']);
});

test('a zone admin cannot open or change someone from another zone', async () => {
  const res = await put(W.za, `/api/admin/crm/people/${W.dewasLead._id}`, { note: 'should not stick' });
  assert.strictEqual(res.status, 403, JSON.stringify(res.body));
  const check = await User.findById(W.dewasLead._id).select('crm.note').lean();
  assert.notStrictEqual(check.crm.note, 'should not stick');
});

test('a zone admin cannot put someone into a zone they do not manage', async () => {
  const res = await post(W.za, '/api/admin/crm/people', { name: 'Outside', phone: '9855555555', zoneId: String(W.dewas._id) });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.message, /do not manage/);
});

test('an import by a zone admin cannot smuggle in another zone', async () => {
  const buf = await sheetBuffer([['Name', 'Phone', 'Zone'], ['Sneaky', '9866666666', 'Dewas']]);
  const res = await upload(W.za, buf, 'commit');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.summary.created, 0);
  assert.match(res.body.data.problemRows[0].problems.join(), /do not manage the zone/);
});

test('a view-only admin can read the list but not add, edit or import', async () => {
  assert.strictEqual((await get(W.readOnly, '/api/admin/crm/people?segment=users')).status, 200);
  assert.strictEqual((await post(W.readOnly, '/api/admin/crm/people', { name: 'N', phone: '9877777777' })).status, 403);
  assert.strictEqual((await put(W.readOnly, `/api/admin/crm/people/${W.lead._id}`, { note: 'x' })).status, 403);
  assert.strictEqual((await post(W.readOnly, '/api/admin/crm/tags', { name: 'Nope', kind: 'tag' })).status, 403);
  const buf = await sheetBuffer([['Name', 'Phone'], ['A', '9888888888']]);
  assert.strictEqual((await upload(W.readOnly, buf, 'commit')).status, 403);
  assert.strictEqual(await User.countDocuments({ phone: '9877777777' }), 0);
});

// ── "Call done" in the edit form ─────────────────────────────────────────────

test('"Call done" saves the date and time support rang, and unticking it clears them', async () => {
  const when = new Date(Date.now() - 2 * 3600 * 1000); // two hours ago
  const local = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}T${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;

  const saved = await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { lastContactedAt: local });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));

  const row = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000004')).body.data[0];
  const stamp = new Date(row.crm.lastContactedAt);
  assert.strictEqual(stamp.getHours(), when.getHours(), 'the hour the admin picked is kept');
  assert.strictEqual(stamp.getMinutes(), when.getMinutes(), 'and so are the minutes');
  const doc = await User.findById(W.dewasLead._id).select('crm.lastContactedBy').lean();
  assert.ok(doc.crm.lastContactedBy, 'who marked it is remembered');

  const cleared = await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { lastContactedAt: null });
  assert.strictEqual(cleared.status, 200);
  const after = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000004')).body.data[0];
  assert.strictEqual(after.crm.lastContactedAt, null, 'unticking "Call done" wipes the stamp');
});

test('a call date in the future, or nonsense, is refused', async () => {
  const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const later = await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { lastContactedAt: future });
  assert.strictEqual(later.status, 400, JSON.stringify(later.body));
  const junk = await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { lastContactedAt: 'not a date' });
  assert.strictEqual(junk.status, 400);
});

// ── services inside a category (Electrician > Fan) ──────────────────────────

test('the zone service list opens up into the services inside each category', async () => {
  const SubCategory = require('../models/SubCategory');
  W.fan = await SubCategory.create({ categoryId: W.electrician._id, title: 'Fan', slug: 'fan', status: 'active' });
  W.wiring = await SubCategory.create({ categoryId: W.electrician._id, title: 'Wiring', slug: 'wiring', status: 'active' });
  await SubCategory.create({ categoryId: W.electrician._id, title: 'Old Thing', slug: 'old-thing', status: 'inactive' });

  const res = await get(W.boss, `/api/admin/crm/zone-services?zoneId=${W.indore._id}`);
  const electrician = res.body.data.find((s) => s.title === 'Electrician');
  assert.deepStrictEqual(electrician.subServices.map((s) => s.title).sort(), ['Fan', 'Wiring'], 'only the live ones');
  const cleaning = res.body.data.find((s) => s.title === 'Cleaning');
  assert.deepStrictEqual(cleaning.subServices, [], 'a category with nothing inside comes back empty');
});

test('picking a service inside a category saves both, and the category is added for you', async () => {
  const res = await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, {
    serviceRequirements: [],                       // the form sent only the inner service
    subServiceRequirements: [String(W.fan._id)]
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const row = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000001')).body.data[0];
  assert.deepStrictEqual(row.crm.serviceRequirements.map((s) => s.title), ['Electrician'], 'the category came along');
  assert.deepStrictEqual(row.crm.subServiceRequirements.map((s) => s.title), ['Fan']);
});

test('the service filter finds people by the category or by the exact service', async () => {
  const byCategory = await get(W.boss, `/api/admin/crm/people?segment=users&service=${W.electrician._id}&limit=50`);
  assert.ok(names(byCategory).includes('Lead Only'));
  const bySub = await get(W.boss, `/api/admin/crm/people?segment=users&service=${W.fan._id}&limit=50`);
  assert.deepStrictEqual(names(bySub), ['Lead Only']);
  const other = await get(W.boss, `/api/admin/crm/people?segment=users&service=${W.wiring._id}&limit=50`);
  assert.deepStrictEqual(names(other), [], 'a service nobody asked for finds nobody');
});

test('a sheet naming a service inside a category imports it, and brings the category with it', async () => {
  const buf = await sheetBuffer([
    ['Name', 'Phone', 'Zone', 'Service Requirement'],
    ['Wiring Wanted', '9899999999', 'Indore', 'Wiring, Cleaning']
  ]);
  const res = await upload(W.boss, buf, 'commit');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 250));
  assert.strictEqual(res.body.data.summary.created, 1);
  const row = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9899999999')).body.data[0];
  assert.deepStrictEqual(row.crm.subServiceRequirements.map((s) => s.title), ['Wiring']);
  assert.deepStrictEqual(row.crm.serviceRequirements.map((s) => s.title).sort(), ['Cleaning', 'Electrician']);
});

// ── search ───────────────────────────────────────────────────────────────────

test('search finds a person by name, email, note or number, however the number is typed', async () => {
  const find = async (term) => names(await get(W.boss, `/api/admin/crm/people?segment=users&limit=50&search=${encodeURIComponent(term)}`));

  assert.deepStrictEqual(await find('lead only'), ['Lead Only'], 'name, letter case ignored');
  assert.deepStrictEqual(await find('  Lead  '), ['Dewas Lead', 'Lead Only'], 'stray spaces are ignored; both names hold "Lead"');
  assert.deepStrictEqual(await find('9000000004'), ['Dewas Lead'], 'the whole number');
  assert.deepStrictEqual(await find('0000004'), ['Dewas Lead'], 'part of a number');

  for (const typed of ['+91 9000000004', '+919000000004', '0 9000000004', '90000-00004', '91 90000 00004']) {
    assert.deepStrictEqual(await find(typed), ['Dewas Lead'], `"${typed}" must find the same person`);
  }

  await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { altPhone: '9700000011', note: 'asked about a leaking tap' });
  assert.deepStrictEqual(await find('9700000011'), ['Dewas Lead'], 'the alternate number');
  assert.deepStrictEqual(await find('leaking tap'), ['Dewas Lead'], 'something written in the note');
  assert.deepStrictEqual(await find('nobody by this name'), [], 'a term nobody matches finds nobody');
});

test('search works together with the filters, and inside one zone only', async () => {
  const withZone = await get(W.boss, `/api/admin/crm/people?segment=users&limit=50&search=Lead&zoneId=${W.dewas._id}`);
  assert.deepStrictEqual(names(withZone), ['Dewas Lead'], 'the zone filter narrows the search, it does not replace it');

  const withService = await get(W.boss, `/api/admin/crm/people?segment=users&limit=50&search=Lead&service=${W.electrician._id}`);
  assert.deepStrictEqual(names(withService), ['Lead Only'], 'and so does the service filter');

  const zoneAdmin = await get(W.za, '/api/admin/crm/people?segment=users&limit=50&search=Lead');
  assert.ok(!names(zoneAdmin).includes('Dewas Lead'), 'a zone admin cannot reach another zone by searching');
  assert.ok(names(zoneAdmin).includes('Lead Only'));
});

test('search works on the Customers list too', async () => {
  const hit = await get(W.boss, '/api/admin/crm/people?segment=customers&limit=50&search=Real');
  assert.deepStrictEqual(names(hit), ['Real Customer']);
  const miss = await get(W.boss, '/api/admin/crm/people?segment=customers&limit=50&search=Lead Only');
  assert.deepStrictEqual(names(miss), [], 'someone who is not a customer does not show up here');
});

// ── today's calls, and the history of one person ────────────────────────────

test('the "called" filter finds today\'s calls, the week\'s, and the people never rung', async () => {
  const CrmActivity = require('../models/CrmActivity');
  await CrmActivity.deleteMany({});
  await User.updateMany({}, { $set: { 'crm.lastContactedAt': null } });

  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  await User.updateOne({ _id: W.lead._id }, { $set: { 'crm.lastContactedAt': new Date() } });
  await User.updateOne({ _id: W.dewasLead._id }, { $set: { 'crm.lastContactedAt': daysAgo(3) } });
  await User.updateOne({ _id: W.pending._id }, { $set: { 'crm.lastContactedAt': daysAgo(40) } });

  const list = async (called) => names(await get(W.boss, `/api/admin/crm/people?segment=users&limit=50&called=${called}`));
  assert.deepStrictEqual(await list('today'), ['Lead Only'], 'only the one rung today');
  assert.deepStrictEqual((await list('week')).sort(), ['Dewas Lead', 'Lead Only'], 'today and the last 7 days');
  const never = await list('never');
  assert.ok(!never.includes('Lead Only') && !never.includes('Dewas Lead'), 'the ones already rung drop out');
});

test('a call and a change are both written to that person\'s history, in words', async () => {
  const CrmActivity = require('../models/CrmActivity');
  await CrmActivity.deleteMany({ userId: W.dewasLead._id });

  // 1. support rings them from the list
  await post(W.boss, `/api/admin/crm/people/${W.dewasLead._id}/contacted`, { note: 'Wants a quote on Monday' });
  // 2. and then writes down what they asked for
  const hot = await post(W.boss, '/api/admin/crm/tags', { name: 'Site visit', kind: 'tag' });
  await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, {
    serviceRequirements: [String(W.plumber._id)],
    tags: [hot.body.data._id],
    followUpDate: '2026-12-31'
  });

  const res = await get(W.boss, `/api/admin/crm/people/${W.dewasLead._id}/history`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const rows = res.body.data;
  assert.strictEqual(rows.length, 2, 'the call and the change are separate lines');
  assert.ok(new Date(rows[0].at) >= new Date(rows[1].at), 'newest first');

  const update = rows.find((r) => r.kind === 'updated');
  const byLabel = Object.fromEntries(update.changes.map((c) => [c.label, c]));
  assert.strictEqual(byLabel['Service requirement'].to, 'Plumber', 'what they asked for, by name');
  assert.strictEqual(byLabel.Tags.to, 'Site visit');
  assert.match(byLabel['Next call on'].to, /Dec 2026/);

  const call = rows.find((r) => r.kind === 'call');
  assert.ok(call.calledAt, 'the time of the call is kept');
  assert.strictEqual(call.by, 'Boss', 'and who made it');
  const noteChange = call.changes.find((c) => c.label === 'Note');
  assert.strictEqual(noteChange.to, 'Wants a quote on Monday');
});

test('Search Details returns user bookings, CRM call logs, and respects admin scope', async () => {
  await post(W.boss, `/api/admin/crm/people/${W.customer._id}/contacted`, { note: 'Search details call' });
  const found = await get(W.boss, '/api/admin/crm/search-details?phone=%2B91%2090000%2000003');
  assert.strictEqual(found.status, 200, JSON.stringify(found.body));
  const [user] = found.body.data;
  assert.strictEqual(user.type, 'user');
  assert.strictEqual(user.profile.email, undefined);
  assert.strictEqual(user.bookingCount, 1);
  assert.strictEqual(user.bookingStatusCounts.completed, 1);
  assert.strictEqual(user.bookings[0].bookingNumber, 'BK-DONE');
  assert.strictEqual(user.callCount, 1);
  assert.strictEqual(user.logs[0].kind, 'call');

  const hidden = await get(W.za, '/api/admin/crm/search-details?phone=9000000004');
  assert.deepStrictEqual(hidden.body.data, [], 'a zone admin cannot find a person outside their zone');
  const visible = await get(W.za, '/api/admin/crm/search-details?phone=9000000001');
  assert.strictEqual(visible.body.data[0].profile.name, 'Lead Only');
});

test('the history remembers what a requirement used to be, even after the tag is deleted', async () => {
  const CrmActivity = require('../models/CrmActivity');
  const tag = await post(W.boss, '/api/admin/crm/tags', { name: 'Temporary', kind: 'tag' });
  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { tags: [tag.body.data._id] });
  await request(app).delete(`/api/admin/crm/tags/${tag.body.data._id}?force=true`).set('Authorization', `Bearer ${W.boss}`);

  const rows = (await get(W.boss, `/api/admin/crm/people/${W.lead._id}/history`)).body.data;
  const line = rows.flatMap((r) => r.changes).find((c) => c.to === 'Temporary');
  assert.ok(line, 'the old value still reads "Temporary" although the tag is gone');
  await CrmActivity.deleteMany({ userId: W.lead._id });
});

test('adding someone, and importing them, are both written down', async () => {
  const made = await post(W.boss, '/api/admin/crm/people', { name: 'History Test', phone: '9700000099', note: 'from the form' });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));
  const first = (await get(W.boss, `/api/admin/crm/people/${made.body.data._id}/history`)).body.data;
  assert.strictEqual(first[0].kind, 'created');
  assert.ok(first[0].changes.some((c) => c.label === 'Note' && c.to === 'from the form'));

  const buf = await sheetBuffer([['Name', 'Phone', 'Note'], ['History Test', '9700000099', 'changed by the sheet']]);
  await upload(W.boss, buf, 'commit');
  const after = (await get(W.boss, `/api/admin/crm/people/${made.body.data._id}/history`)).body.data;
  assert.strictEqual(after[0].kind, 'imported');
  const note = after[0].changes.find((c) => c.label === 'Note');
  assert.deepStrictEqual([note.from, note.to], ['from the form', 'changed by the sheet'], 'old and new, both kept');
});

test('a zone admin cannot read the history of someone in another zone', async () => {
  assert.strictEqual((await get(W.za, `/api/admin/crm/people/${W.dewasLead._id}/history`)).status, 403);
  assert.strictEqual((await get(W.za, `/api/admin/crm/people/${W.lead._id}/history`)).status, 200);
});

// ── the form opens empty, so saving it clears what is not filled in ─────────

test('saving an empty support form clears the old details, and the history keeps them', async () => {
  const CrmActivity = require('../models/CrmActivity');
  const made = await post(W.boss, '/api/admin/crm/people', {
    name: 'Clear Me', phone: '9700000077', altPhone: '9700000078',
    zoneId: String(W.indore._id), serviceRequirements: [String(W.electrician._id)],
    subServiceRequirements: [String(W.fan._id)], note: 'wanted a fan fitted',
    followUpDate: '2026-12-01'
  });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));
  const id = made.body.data._id;
  await CrmActivity.deleteMany({ userId: id });

  const before = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9700000077')).body.data[0];
  assert.strictEqual(before.crm.zone.name, 'Indore');
  assert.strictEqual(before.crm.note, 'wanted a fan fitted');

  // this is exactly what the empty form sends back after one more call
  const res = await put(W.boss, `/api/admin/crm/people/${id}`, {
    name: 'Clear Me', altPhone: '9700000078', email: '',
    zoneId: null, serviceRequirements: [], subServiceRequirements: [],
    tags: [], priority: null, followUpDate: null, lastContactedAt: null, note: 'called again, not interested'
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));

  const after = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9700000077')).body.data[0];
  assert.strictEqual(after.crm.zone, null, 'the zone it was left empty is cleared');
  assert.deepStrictEqual(after.crm.serviceRequirements, [], 'and so is what they used to ask for');
  assert.deepStrictEqual(after.crm.subServiceRequirements, []);
  assert.strictEqual(after.crm.followUpDate, null);
  assert.strictEqual(after.crm.note, 'called again, not interested', 'what was filled in is saved');
  assert.strictEqual(after.crm.altPhone, '9700000078', 'their number is not a per-call detail');

  const history = (await get(W.boss, `/api/admin/crm/people/${id}/history`)).body.data;
  const changes = Object.fromEntries(history[0].changes.map((c) => [c.label, c]));
  assert.deepStrictEqual([changes.Zone.from, changes.Zone.to], ['Indore', ''], 'was Indore, now nothing');
  assert.deepStrictEqual(
    [changes['Service requirement'].from, changes['Service requirement'].to], ['Electrician', ''],
    'the old requirement is still readable in the history'
  );
  assert.deepStrictEqual([changes['Services inside'].from, changes['Services inside'].to], ['Fan', '']);
  assert.deepStrictEqual([changes.Note.from, changes.Note.to], ['wanted a fan fitted', 'called again, not interested']);
});

// ── the CRM Logs page ────────────────────────────────────────────────────────

test('CRM Logs shows calls and changes for everyone, newest first', async () => {
  const CrmActivity = require('../models/CrmActivity');
  await CrmActivity.deleteMany({});

  await post(W.boss, `/api/admin/crm/people/${W.lead._id}/contacted`, {});
  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { note: 'wants a quote' });

  const res = await get(W.boss, '/api/admin/crm/logs?limit=50');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.length, 2);
  assert.ok(new Date(res.body.data[0].at) >= new Date(res.body.data[1].at), 'newest first');

  const row = res.body.data[0];
  assert.strictEqual(row.person.name, 'Lead Only', 'the line says who it is about');
  assert.strictEqual(row.person.phone, '9000000001');
  assert.strictEqual(row.by, 'Boss', 'and who did it');
  assert.ok(['call', 'updated'].includes(row.kind));
});

test('CRM Logs can be narrowed by what happened, by who did it and by date', async () => {
  const onlyCalls = await get(W.boss, '/api/admin/crm/logs?kind=call&limit=50');
  assert.ok(onlyCalls.body.data.length >= 1);
  assert.ok(onlyCalls.body.data.every((r) => r.kind === 'call'));

  const byPerson = await get(W.boss, '/api/admin/crm/logs?limit=50&search=9000000001');
  assert.ok(byPerson.body.data.every((r) => r.person.phone === '9000000001'));

  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const future = await get(W.boss, `/api/admin/crm/logs?limit=50&from=${tomorrow.toISOString().slice(0, 10)}`);
  assert.strictEqual(future.body.data.length, 0, 'nothing was logged tomorrow');

  const admins = await get(W.boss, '/api/admin/crm/logs/admins');
  assert.ok(admins.body.data.some((a) => a.name === 'Boss'));
});

test('a zone admin reads the logs of their own zone only, and nothing for people with no zone', async () => {
  const CrmActivity = require('../models/CrmActivity');
  await CrmActivity.deleteMany({});

  // three people: one in Indore, one in Dewas, one with no zone at all
  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { zoneId: String(W.indore._id), note: 'indore person' });
  await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { zoneId: String(W.dewas._id), note: 'dewas person' });
  const noZone = await post(W.boss, '/api/admin/crm/people', { name: 'No Zone Person', phone: '9700000055', note: 'nobody owns me' });
  await put(W.boss, `/api/admin/crm/people/${noZone.body.data._id}`, { note: 'still nobody' });

  const boss = await get(W.boss, '/api/admin/crm/logs?limit=50');
  const bossNames = [...new Set(boss.body.data.map((r) => r.person.name))].sort();
  assert.deepStrictEqual(bossNames, ['Dewas Lead', 'Lead Only', 'No Zone Person'], 'the Super Admin sees everyone');

  const za = await get(W.za, '/api/admin/crm/logs?limit=50');
  assert.strictEqual(za.status, 200, JSON.stringify(za.body));
  const zaNames = [...new Set(za.body.data.map((r) => r.person.name))];
  assert.deepStrictEqual(zaNames, ['Lead Only'], 'only their own zone; no Dewas, and nobody without a zone');
  assert.ok(za.body.data.every((r) => r.zone === 'Indore'));
});

test('moving someone to another zone moves their whole history with them', async () => {
  const before = await get(W.za, '/api/admin/crm/logs?limit=50');
  assert.ok(before.body.data.some((r) => r.person.name === 'Lead Only'), 'the Indore admin can read them now');

  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { zoneId: String(W.dewas._id) });

  const after = await get(W.za, '/api/admin/crm/logs?limit=50');
  assert.ok(!after.body.data.some((r) => r.person.name === 'Lead Only'),
    'once they are in Dewas the Indore admin can read none of their history, not even the older lines');

  const boss = await get(W.boss, '/api/admin/crm/logs?limit=50&search=Lead Only');
  assert.ok(boss.body.data.length >= 2, 'the history itself is untouched');
  assert.ok(boss.body.data.every((r) => r.zone === 'Dewas'), 'and now reads as Dewas');

  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { zoneId: String(W.indore._id) });
});

test('an admin without the CRM Logs right cannot open them', async () => {
  assert.strictEqual((await get(W.readOnly, '/api/admin/crm/logs')).status, 403);
  assert.strictEqual((await get(W.readOnly, '/api/admin/crm/logs/admins')).status, 403);
});

// ── IVR numbers, vendors, and Today's Calls ─────────────────────────────────

const Vendor = require('../models/Vendor');
const CallPlan = require('../models/CallPlan');
const CrmActivity = require('../models/CrmActivity');

const IST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
const istKey = (d = new Date()) => IST.format(d);
const keyPlus = (n) => { const d = new Date(`${istKey()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dmyOf = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;

const uploadPlan = (token, buf, mode, fields = {}) => {
  const r = request(app).post(`/api/admin/crm/call-plan/import?mode=${mode}`).set('Authorization', `Bearer ${token}`);
  Object.entries(fields).forEach(([k, v]) => r.field(k, String(v)));
  return r.attach('file', buf, 'plan.xlsx');
};
const planOf = (token, type, date, extra = '') => get(token, `/api/admin/crm/call-plan?type=${type}&date=${date}${extra}`);
const phonesOf = (res) => res.body.data.map((r) => r.person.phone).sort();

const addVendor = async (tag, phone, zone, approval = 'approved') => (await Vendor.collection.insertOne({
  name: `Vendor ${tag}`, businessName: `Biz ${tag}`, phone, email: `${tag.toLowerCase()}@v.test`,
  approvalStatus: approval, isActive: true, zoneId: zone ? zone._id : null, zoneIds: zone ? [zone._id] : [],
  categories: [String(W.electrician._id)], createdAt: new Date(), updatedAt: new Date()
})).insertedId;

const addBooking = (tag, vendorId, status) => Booking.collection.insertOne({
  bookingNumber: `VB-${tag}`, vendorId, userId: W.customer._id, zoneId: W.indore._id, status,
  serviceCategory: 'Electrician', serviceName: 'Fan fitting', finalAmount: 500, totalAmount: 500,
  paymentStatus: 'paid', scheduledDate: new Date(), createdAt: new Date(), updatedAt: new Date()
});

// ── IVR numbers ──

test('an IVR number is only a line: name, number and one zone, with counts', async () => {
  const made = await post(W.boss, '/api/admin/crm/ivr', { name: 'Rohit Line', number: '9811112222', zoneId: String(W.indore._id) });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));
  W.agent = made.body.data._id;

  const row = (await get(W.boss, '/api/admin/crm/ivr')).body.data.find((a) => String(a._id) === String(W.agent));
  assert.strictEqual(row.number, '9811112222');
  assert.strictEqual(row.zone.name, 'Indore');
  assert.deepStrictEqual([row.assignedUsers, row.assignedVendors], [0, 0], 'nobody on it yet');
  assert.strictEqual(row.email, undefined, 'there is no login behind it');

  const dupe = await post(W.boss, '/api/admin/crm/ivr', { name: 'Another', number: '9811112222', zoneId: String(W.indore._id) });
  assert.strictEqual(dupe.status, 409, 'the same number cannot be added twice');
  assert.strictEqual((await post(W.boss, '/api/admin/crm/ivr', { name: 'Bad', number: '12345', zoneId: String(W.indore._id) })).status, 400);
  assert.strictEqual(await Admin.countDocuments({ role: 'IVR_AGENT' }), 0, 'no admin account is made');
});

test('a source is made like a tag, set on a person, filtered, and cleared when deleted', async () => {
  const made = await post(W.boss, '/api/admin/crm/tags', { name: 'Instagram', kind: 'source' });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));
  const list = await get(W.boss, '/api/admin/crm/tags');
  assert.deepStrictEqual(list.body.data.sources.map((x) => x.name), ['Instagram']);

  const saved = await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { leadSource: String(made.body.data._id) });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  const row = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000001')).body.data[0];
  assert.strictEqual(row.crm.leadSource.name, 'Instagram');
  const filtered = await get(W.boss, `/api/admin/crm/people?segment=users&leadSource=${made.body.data._id}`);
  assert.deepStrictEqual(filtered.body.data.map((r) => r.phone), ['9000000001']);
  const hist = await get(W.boss, `/api/admin/crm/people/${W.lead._id}/history`);
  assert.ok(JSON.stringify(hist.body).includes('Source'), 'the change is in the history');

  const del = await request(app).delete(`/api/admin/crm/tags/${made.body.data._id}?force=true`).set('Authorization', `Bearer ${W.boss}`);
  assert.strictEqual(del.status, 200, JSON.stringify(del.body));
  assert.strictEqual((await User.findById(W.lead._id).select('crm').lean()).crm.leadSource, null);
});

test('users and vendors can be given a default number from their list', async () => {
  await put(W.boss, `/api/admin/crm/people/${W.lead._id}`, { zoneId: String(W.indore._id) });
  await put(W.boss, `/api/admin/crm/people/${W.dewasLead._id}`, { zoneId: String(W.dewas._id) });
  const users = await post(W.boss, '/api/admin/crm/people/assign-ivr', {
    userIds: [String(W.lead._id), String(W.dewasLead._id)], ivrAgentId: W.agent
  });
  assert.strictEqual(users.status, 200, JSON.stringify(users.body));
  assert.strictEqual(users.body.data.assigned, 2);

  W.vIND = await addVendor('IND', '9300000001', W.indore);
  W.vDWS = await addVendor('DWS', '9300000002', W.dewas);
  W.vNOZ = await addVendor('NOZ', '9300000003', null, 'pending');
  const vendors = await post(W.boss, '/api/admin/crm/vendors/assign-ivr', { vendorIds: [String(W.vIND)], ivrAgentId: W.agent });
  assert.strictEqual(vendors.status, 200, JSON.stringify(vendors.body));

  const row = (await get(W.boss, '/api/admin/crm/ivr')).body.data.find((a) => String(a._id) === String(W.agent));
  assert.deepStrictEqual([row.assignedUsers, row.assignedVendors], [2, 1]);
  // the Dewas person keeps no default: they must not carry the Indore number into later sheets
  await post(W.boss, '/api/admin/crm/people/assign-ivr', { userIds: [String(W.dewasLead._id)], ivrAgentId: null });
});

// ── Signup Vendors / Active Vendors ──

test('vendors are Signup until a booking of theirs is completed, then Active', async () => {
  await addBooking('IND', W.vIND, 'completed');
  await addBooking('DWS', W.vDWS, 'accepted'); // given a booking, not finished: still a signup

  const names = (res) => res.body.data.map((v) => v.name).sort();
  const signups = await get(W.boss, '/api/admin/crm/vendors?segment=signups&limit=50');
  assert.strictEqual(signups.status, 200, JSON.stringify(signups.body));
  assert.deepStrictEqual(names(signups), ['Vendor DWS', 'Vendor NOZ'], 'a booking that is only accepted does not make a vendor active');
  const active = await get(W.boss, '/api/admin/crm/vendors?segment=active&limit=50');
  assert.deepStrictEqual(names(active), ['Vendor IND']);
  assert.strictEqual(active.body.data[0].stats.completedBookings, 1);
  assert.deepStrictEqual(active.body.data[0].zones.map((z) => z.name), ['Indore']);
  assert.deepStrictEqual(active.body.data[0].services.map((s) => s.title), ['Electrician'], 'the services come from their categories');

  const stats = await get(W.boss, '/api/admin/crm/vendors/stats');
  assert.deepStrictEqual(stats.body.data, { signups: 2, active: 1 });

  await Booking.collection.updateOne({ bookingNumber: 'VB-DWS' }, { $set: { status: 'completed' } });
  assert.ok(names(await get(W.boss, '/api/admin/crm/vendors?segment=active&limit=50')).includes('Vendor DWS'), 'finishing it moves them over by itself');
  await Booking.collection.updateOne({ bookingNumber: 'VB-DWS' }, { $set: { status: 'accepted' } });
});

test('a vendor row takes support details, a call, and keeps the history', async () => {
  const tag = await post(W.boss, '/api/admin/crm/tags', { name: 'Docs pending', kind: 'tag' });
  const when = new Date(Date.now() - 3600 * 1000).toISOString();
  const res = await put(W.boss, `/api/admin/crm/vendors/${W.vNOZ}`, {
    note: 'KYC photo is blurred', tags: [tag.body.data._id], followUpDate: '2026-12-20', lastContactedAt: when
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));

  const row = (await get(W.boss, '/api/admin/crm/vendors?segment=signups&search=9300000003')).body.data[0];
  assert.strictEqual(row.crm.note, 'KYC photo is blurred');
  assert.deepStrictEqual(row.crm.tags.map((t) => t.name), ['Docs pending']);
  assert.ok(row.crm.lastContactedAt, 'the call date is on the row');

  const history = (await get(W.boss, `/api/admin/crm/vendors/${W.vNOZ}/history`)).body.data;
  assert.strictEqual(history[0].kind, 'call');
  assert.ok(history[0].changes.some((c) => c.label === 'Note' && c.to === 'KYC photo is blurred'));
  assert.ok(history[0].changes.some((c) => c.label === 'Tags' && c.to === 'Docs pending'));

  await addBooking('NOZ_SEARCH', W.vNOZ, 'accepted');
  const details = await get(W.boss, '/api/admin/crm/search-details?phone=9300000003');
  assert.strictEqual(details.status, 200, JSON.stringify(details.body));
  const vendor = details.body.data.find((row) => row.type === 'vendor');
  assert.strictEqual(vendor.profile.businessName, 'Biz NOZ');
  assert.strictEqual(vendor.bookingCount, 1);
  assert.strictEqual(vendor.bookings[0].bookingNumber, 'VB-NOZ_SEARCH');
  assert.strictEqual(vendor.callCount, 1);
  assert.strictEqual(vendor.logs[0].kind, 'call');

  const future = await put(W.boss, `/api/admin/crm/vendors/${W.vNOZ}`, { lastContactedAt: new Date(Date.now() + 86400000).toISOString() });
  assert.strictEqual(future.status, 400, 'a call cannot be in the future');
});

test('a zone admin sees and edits only the vendors of their own zone', async () => {
  const list = await get(W.za, '/api/admin/crm/vendors?segment=active&limit=50');
  assert.strictEqual(list.status, 200, JSON.stringify(list.body));
  assert.deepStrictEqual(list.body.data.map((v) => v.name), ['Vendor IND']);
  const signups = await get(W.za, '/api/admin/crm/vendors?segment=signups&limit=50');
  assert.ok(!signups.body.data.some((v) => v.name === 'Vendor DWS'), 'no Dewas vendor');

  assert.strictEqual((await put(W.za, `/api/admin/crm/vendors/${W.vDWS}`, { note: 'x' })).status, 403, 'not their zone');
  assert.strictEqual((await put(W.za, `/api/admin/crm/vendors/${W.vIND}`, { note: 'checked' })).status, 200);
});

test('a vendor list downloads as a real spreadsheet', async () => {
  const exp = await get(W.boss, '/api/admin/crm/vendors/export?segment=active').buffer().parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.strictEqual(exp.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(exp.body);
  assert.strictEqual(wb.worksheets[0].getRow(2).getCell(1).value, 'Vendor IND');
});

// ── the sheet and Today's Calls ──

test('the Users upload goes to the Users list and the Vendors upload to the Vendors list', async () => {
  await CallPlan.deleteMany({});
  const today = istKey();
  const later = keyPlus(3);

  const userSheet = await sheetBuffer([
    ['Phone', 'Name', 'Date', 'Note'],
    ['9000000001', 'Lead Only', dmyOf(today), 'ring before noon'],
    ['9000000001', 'Lead Only', dmyOf(later), 'follow up'],
    ['9888888888', '', dmyOf(today), '']
  ]);
  const vendorSheet = await sheetBuffer([
    ['Phone', 'Date', 'Note'],
    ['9300000001', dmyOf(today), 'ask about the invoice'],
    ['9399999999', dmyOf(today), '']
  ]);

  const up = await uploadPlan(W.boss, userSheet, 'preview', { defaultType: 'user' });
  assert.strictEqual(up.status, 200, JSON.stringify(up.body).slice(0, 250));
  assert.deepStrictEqual([up.body.data.summary.plan, up.body.data.summary.user, up.body.data.summary.vendor, up.body.data.summary.skip], [2, 2, 0, 1],
    'two calls for the known user; an unknown number with no name is skipped');
  const vp = await uploadPlan(W.boss, vendorSheet, 'preview', { defaultType: 'vendor' });
  assert.deepStrictEqual([vp.body.data.summary.plan, vp.body.data.summary.vendor, vp.body.data.summary.skip], [1, 1, 1]);
  assert.match(vp.body.data.problemRows.map((p) => p.problems.join()).join(' | '), /has signed up yet/, 'a vendor is never created from a sheet');
  assert.strictEqual(await CallPlan.countDocuments({}), 0, 'the preview saves nothing');

  assert.strictEqual((await uploadPlan(W.boss, userSheet, 'commit', { defaultType: 'user' })).body.data.summary.added, 2);
  assert.strictEqual((await uploadPlan(W.boss, vendorSheet, 'commit', { defaultType: 'vendor' })).body.data.summary.added, 1);

  const users = await planOf(W.boss, 'user', today);
  assert.deepStrictEqual(phonesOf(users), ['9000000001'], 'the user dated today');
  const vendors = await planOf(W.boss, 'vendor', today);
  assert.deepStrictEqual(phonesOf(vendors), ['9300000001'], 'the vendor is on the vendor list, not the user list');
  assert.deepStrictEqual(users.body.typeCounts, { user: 1, vendor: 1 }, 'the Users / Vendors tabs know how many are left');
  assert.strictEqual(vendors.body.data[0].person.businessName, 'Biz IND');

  assert.deepStrictEqual(phonesOf(await planOf(W.boss, 'user', later)), ['9000000001'], 'the later row waits for its own day');
  assert.deepStrictEqual(phonesOf(await planOf(W.boss, 'vendor', later)), [], 'and no vendor is planned then');
});

test('a vendor number uploaded from the Users tab is not a vendor call', async () => {
  const buf = await sheetBuffer([['Phone', 'Date'], ['9300000001', dmyOf(keyPlus(6))]]);
  const asUsers = await uploadPlan(W.boss, buf, 'preview');
  assert.strictEqual(asUsers.body.data.summary.plan, 0, 'read as a user number, which nobody has');
  const asVendors = await uploadPlan(W.boss, buf, 'preview', { defaultType: 'vendor' });
  assert.strictEqual(asVendors.body.data.summary.plan, 1);
  assert.strictEqual(asVendors.body.data.summary.vendor, 1);
});

test('common headings work: "Mobile Number"; a leftover Type column is ignored', async () => {
  const today = istKey();
  const buf = await sheetBuffer([
    ['Name', 'Mobile Number', 'Type', 'Date'],
    ['Lead Only', '9000000001', 'User', dmyOf(today)],
    ['Lead Only', '+91 90000 00001', 'whatever', dmyOf(keyPlus(9))]
  ]);
  const res = await uploadPlan(W.boss, buf, 'preview');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 250));
  const s = res.body.data.summary;
  assert.deepStrictEqual([s.plan, s.user, s.skip], [2, 2, 0]);
  assert.ok(res.body.data.summary.ignoredColumns.includes('Type'));
});

test('a real Excel date cell works like a typed date', async () => {
  const key = keyPlus(2);
  const [y, m, d] = key.split('-').map(Number);
  const buf = await sheetBuffer([['Phone', 'Date'], ['9000000001', new Date(Date.UTC(y, m - 1, d))]]);
  const res = await uploadPlan(W.boss, buf, 'commit');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 200));
  assert.strictEqual(res.body.data.summary.added, 1);
  assert.deepStrictEqual(phonesOf(await planOf(W.boss, 'user', key)), ['9000000001'], 'it lands on the day the cell showed');
});

test('a number that is not on the Users list yet is added as a new person, with their zone', async () => {
  const today = istKey();
  const buf = await sheetBuffer([
    ['Phone', 'Name', 'Date', 'Zone'],
    ['9811000001', 'Fresh Lead', dmyOf(today), 'Indore'],
    ['9811000001', 'Fresh Lead', dmyOf(keyPlus(1)), 'Indore'],
    ['9811000002', 'No Zone Lead', dmyOf(today), '']
  ]);
  const before = await User.countDocuments({});
  const preview = await uploadPlan(W.boss, buf, 'preview');
  const s = preview.body.data.summary;
  assert.deepStrictEqual([s.plan, s.newPeople, s.noZone], [3, 2, 1], 'two people are new, and one of the calls has no zone');
  assert.strictEqual(await User.countDocuments({}), before, 'the preview adds nobody');

  const commit = await uploadPlan(W.boss, buf, 'commit');
  assert.strictEqual(commit.body.data.summary.created, 2);
  assert.strictEqual(await User.countDocuments({ phone: '9811000001' }), 1, 'a person on two days is added once');

  const fresh = await User.findOne({ phone: '9811000001' }).lean();
  assert.strictEqual(String(fresh.crm.zoneId), String(W.indore._id));
  assert.strictEqual(fresh.crm.source, 'import');
  assert.strictEqual((await CrmActivity.findOne({ userId: fresh._id, kind: 'created' }).lean()).adminName, 'Boss', 'and it is in the CRM log');

  const boss = phonesOf(await planOf(W.boss, 'user', today));
  assert.ok(boss.includes('9811000001') && boss.includes('9811000002'));
  assert.ok(!phonesOf(await planOf(W.za, 'user', today)).includes('9811000001'), 'not assigned yet: the Indore admin sees nothing');
  const mineIds = (await planOf(W.boss, 'user', today)).body.data.filter((r) => r.person.phone === '9811000001').map((r) => r._id);
  const assigned = await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: mineIds, ivrId: W.agent });
  assert.strictEqual(assigned.status, 200, JSON.stringify(assigned.body));
  const za = phonesOf(await planOf(W.za, 'user', today));
  assert.ok(za.includes('9811000001'), 'once assigned to an Indore number, the Indore admin sees it');
  assert.ok(!za.includes('9811000002'), 'a call assigned to nobody stays with the Super Admin');

  const off = await uploadPlan(W.boss, await sheetBuffer([['Phone', 'Name', 'Date'], ['9811000077', 'Skip Me', dmyOf(today)]]), 'preview', { createMissing: 'false' });
  assert.strictEqual(off.body.data.summary.plan, 0, 'with "add new people" off, an unknown number is only skipped');
});

test('a zone admin plans only their own zone, and a new person defaults to it', async () => {
  const today = istKey();
  const buf = await sheetBuffer([
    ['Phone', 'Name', 'Date', 'Zone'],
    ['9811000003', 'In Indore', dmyOf(today), 'Indore'],
    ['9811000004', 'In Dewas', dmyOf(today), 'Dewas'],
    ['9811000005', 'No Zone Column', dmyOf(today), ''],
  ]);
  const res = await uploadPlan(W.za, buf, 'commit');
  assert.strictEqual(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  assert.strictEqual(res.body.data.summary.created, 2, 'Indore, and the one with no zone, which takes their only zone');
  const why = (await uploadPlan(W.za, buf, 'preview')).body.data.problemRows.map((p) => p.problems.join()).join(' | ');
  assert.match(why, /do not manage the zone "Dewas"/);
  const dewasVendor = await sheetBuffer([['Phone', 'Date'], ['9300000002', dmyOf(today)]]);
  const vwhy = (await uploadPlan(W.za, dewasVendor, 'preview', { defaultType: 'vendor' })).body.data.problemRows.map((p) => p.problems.join()).join(' | ');
  assert.match(vwhy, /no vendor with this number in your zones/, 'a Dewas vendor is refused too, and not even named');
  assert.strictEqual((await User.findOne({ phone: '9811000005' }).lean()).crm.zoneId.toString(), String(W.indore._id));
  assert.strictEqual(await User.countDocuments({ phone: '9811000004' }), 0, 'nobody is added into Dewas');
});

test("marking a call done takes it off the To call list, and the person's record says when", async () => {
  const today = istKey();
  const pending = await planOf(W.boss, 'user', today, '&status=pending');
  const entry = pending.body.data.find((r) => r.person.phone === '9000000001');
  const before = pending.body.summary;

  const done = await put(W.boss, `/api/admin/crm/call-plan/${entry._id}`, { status: 'done', note: 'spoke, wants Monday', nextCallDate: keyPlus(7) });
  assert.strictEqual(done.status, 200, JSON.stringify(done.body));

  const after = await planOf(W.boss, 'user', today, '&status=pending');
  assert.ok(!phonesOf(after).includes('9000000001'), 'it has left the list');
  assert.strictEqual(after.body.summary.pending, before.pending - 1);
  assert.strictEqual(after.body.summary.done, before.done + 1, 'the counters ignore the filter, so Called still counts');
  assert.deepStrictEqual(phonesOf(await planOf(W.boss, 'user', today, '&status=done')), ['9000000001'], 'and sits under Called');

  const person = await User.findById(W.lead._id).select('crm').lean();
  assert.ok(person.crm.lastContactedAt, 'the person was called');
  assert.strictEqual(person.crm.followUpDate.toISOString().slice(0, 10), keyPlus(7), 'and the next call is on their record');
  const log = await CrmActivity.findOne({ userId: W.lead._id, kind: 'call' }).sort({ createdAt: -1 }).lean();
  assert.strictEqual(log.adminName, 'Boss');
  assert.ok(log.changes.some((c) => c.label === 'Call outcome' && c.to === 'spoke, wants Monday'));
  assert.ok(log.changes.some((c) => c.label === 'Next call on'));

  const list = await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000001');
  assert.ok(list.body.data[0].crm.lastContactedAt, 'All Users shows when they were called');

  await put(W.boss, `/api/admin/crm/call-plan/${entry._id}`, { status: 'pending' });
  assert.ok(phonesOf(await planOf(W.boss, 'user', today, '&status=pending')).includes('9000000001'), 'it can be put back');
});

test('a vendor call done writes to the vendor, the vendor history and the CRM Logs', async () => {
  const today = istKey();
  const entry = (await planOf(W.boss, 'vendor', today, '&status=pending')).body.data[0];
  assert.strictEqual(entry.person.phone, '9300000001');

  const done = await put(W.boss, `/api/admin/crm/call-plan/${entry._id}`, { status: 'done', note: 'invoice sent' });
  assert.strictEqual(done.status, 200, JSON.stringify(done.body));

  assert.deepStrictEqual(phonesOf(await planOf(W.boss, 'vendor', today, '&status=pending')), [], 'nothing left to call');
  const vendor = await Vendor.findById(W.vIND).select('crm').lean();
  assert.ok(vendor.crm.lastContactedAt, 'the vendor shows as called');
  const row = (await get(W.boss, '/api/admin/crm/vendors?segment=active&search=9300000001')).body.data[0];
  assert.ok(row.crm.lastContactedAt, 'in the Active Vendors list too');

  const logs = await get(W.boss, '/api/admin/crm/logs?type=vendor&limit=50');
  assert.ok(logs.body.data.length >= 1 && logs.body.data.every((r) => r.type === 'vendor'), 'tagged as vendor');
  assert.ok(logs.body.data.some((r) => r.changes.some((c) => c.to === 'invoice sent')));
  const onlyUsers = await get(W.boss, '/api/admin/crm/logs?type=user&limit=50');
  assert.ok(onlyUsers.body.data.every((r) => r.type === 'user'));

  const za = await get(W.za, '/api/admin/crm/logs?limit=50');
  assert.ok(za.body.data.some((r) => r.type === 'vendor'), 'the Indore admin reads the Indore vendor');
  assert.ok(!za.body.data.some((r) => r.person.name === 'Biz DWS'));
});

test('the sheet can be uploaded again without adding a second row, or undoing a call that was done', async () => {
  const today = istKey();
  const before = await CallPlan.countDocuments({});
  const buf = await sheetBuffer([['Phone', 'Date', 'Note'], ['9300000001', dmyOf(today), 'updated note']]);
  assert.strictEqual((await uploadPlan(W.boss, buf, 'commit', { defaultType: 'vendor' })).status, 200);
  assert.strictEqual(await CallPlan.countDocuments({}), before, 'no duplicate for the same vendor and day');
  const row = (await planOf(W.boss, 'vendor', today, '&status=done')).body.data[0];
  assert.strictEqual(row.note, 'updated note');
  assert.strictEqual(row.status, 'done', 'a call already made stays made');
});

test('Other days shows what is coming up and what was missed', async () => {
  await CallPlan.create({ subjectType: 'user', subjectId: W.dewasLead._id, dayKey: keyPlus(-2), callDate: new Date(), status: 'pending' });
  await CallPlan.create({ subjectType: 'user', subjectId: W.pending._id, dayKey: keyPlus(-3), callDate: new Date(), status: 'done' });

  const days = await get(W.boss, '/api/admin/crm/call-plan/days?type=user');
  assert.strictEqual(days.status, 200, JSON.stringify(days.body));
  assert.ok(days.body.schedule.some((d) => d.date === keyPlus(3) && d.total >= 1), 'the date-wise list says how many calls are on each day');
  assert.deepStrictEqual(days.body.schedule.map((d) => d.date), [...days.body.schedule.map((d) => d.date)].sort());
  assert.strictEqual(days.body.today, istKey());
  assert.ok(days.body.upcoming.some((d) => d.date === keyPlus(3)), 'the day three days away has calls waiting');
  assert.ok(days.body.upcoming.every((d) => d.date > istKey()), 'only days after today');
  assert.deepStrictEqual(days.body.overdue.map((d) => d.date), [keyPlus(-2)], 'a missed day with calls still to make; a day that was all done is not listed');
  assert.deepStrictEqual(days.body.upcoming.map((d) => d.date), [...days.body.upcoming.map((d) => d.date)].sort(), 'in date order');

  const vendorDays = await get(W.boss, '/api/admin/crm/call-plan/days?type=vendor');
  assert.deepStrictEqual(vendorDays.body.overdue, [], 'vendors have their own days');

  const summary = await get(W.boss, '/api/admin/crm/call-plan/summary');
  assert.strictEqual(summary.status, 200);
  assert.ok(summary.body.data.user >= 1);
  assert.strictEqual(summary.body.data.total, summary.body.data.user + summary.body.data.vendor);
});

test('the Super Admin assigns calls to a number; the zone admin sees only those', async () => {
  const today = istKey();
  const second = await post(W.boss, '/api/admin/crm/ivr', { name: 'Dewas Line', number: '9822223333', zoneId: String(W.dewas._id) });
  assert.strictEqual(second.status, 201, JSON.stringify(second.body));
  W.agent2 = second.body.data._id;

  const all = (await planOf(W.boss, 'user', today)).body.data;
  const lead = all.find((r) => r.person.phone === '9000000001');
  assert.ok(lead, 'the Super Admin sees every call');
  await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [lead._id], ivrId: null });

  // assigned to a Dewas number: the Indore admin must not see it
  await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [lead._id], ivrId: W.agent2 });
  assert.ok(!phonesOf(await planOf(W.za, 'user', today)).includes('9000000001'), "a Dewas number is not the Indore admin's");

  // moved to the Indore number: now it shows up
  await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [lead._id], ivrId: W.agent });
  const seen = await planOf(W.za, 'user', today);
  assert.ok(phonesOf(seen).includes('9000000001'));
  assert.strictEqual(seen.body.data.find((r) => r.person.phone === '9000000001').agent.number, '9811112222');

  // taken back: the Super Admin only
  await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [lead._id], ivrId: null });
  assert.ok(!phonesOf(await planOf(W.za, 'user', today)).includes('9000000001'));
  assert.ok(phonesOf(await planOf(W.boss, 'user', today)).includes('9000000001'));

  // the filter on the page
  await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [lead._id], ivrId: W.agent });
  assert.ok(phonesOf(await planOf(W.boss, 'user', today, `&ivrAgentId=${W.agent}`)).includes('9000000001'));
  assert.ok(!phonesOf(await planOf(W.boss, 'user', today, '&ivrAgentId=none')).includes('9000000001'));

  // All Users shows which IVR number the person's next call is assigned to
  const row = (await get(W.boss, '/api/admin/crm/people?segment=users&search=9000000001')).body.data[0];
  assert.strictEqual(row.crm.ivr.number, '9811112222');
  assert.strictEqual(row.crm.ivr.kind, 'call');
});

test('vendors work the same: a vendor call is assigned to a number, the list shows it, the Indore admin sees only theirs', async () => {
  const today = istKey();
  await CallPlan.deleteMany({ subjectType: 'vendor' });
  await post(W.boss, '/api/admin/crm/vendors/assign-ivr', { vendorIds: [String(W.vIND)], ivrAgentId: null }); // no default number
  await uploadPlan(W.boss, await sheetBuffer([['Phone', 'Date'], ['9300000001', dmyOf(today)], ['9300000002', dmyOf(today)]]), 'commit', { defaultType: 'vendor' });
  const all = (await planOf(W.boss, 'vendor', today)).body.data;
  assert.strictEqual(all.length, 2);
  assert.deepStrictEqual(phonesOf(await planOf(W.za, 'vendor', today)), [], 'nothing assigned: the Indore admin sees none');

  const indore = all.find((r) => r.person.phone === '9300000001');
  const dewas = all.find((r) => r.person.phone === '9300000002');
  assert.strictEqual((await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [indore._id], ivrId: W.agent })).status, 200);
  assert.strictEqual((await post(W.boss, '/api/admin/crm/call-plan/assign', { ids: [dewas._id], ivrId: W.agent2 })).status, 200);
  assert.deepStrictEqual(phonesOf(await planOf(W.za, 'vendor', today)), ['9300000001'], 'only the one on an Indore number');

  const row = (await get(W.boss, '/api/admin/crm/vendors?segment=active&search=9300000001')).body.data[0];
  assert.strictEqual(row.crm.ivr.number, '9811112222');
  assert.strictEqual(row.crm.ivr.kind, 'call');

  // from the vendor list: the open call moves with the vendor
  const moved = await post(W.boss, '/api/admin/crm/vendors/assign-ivr', { vendorIds: [String(W.vDWS)], ivrAgentId: W.agent });
  assert.ok(moved.body.data.movedCalls >= 1, JSON.stringify(moved.body));
  assert.deepStrictEqual(phonesOf(await planOf(W.za, 'vendor', today)), ['9300000001', '9300000002']);
});

test('a zone admin can only assign to numbers of their own zone, and only calls they can see', async () => {
  const today = istKey();
  const mine = (await planOf(W.za, 'user', today)).body.data[0];
  const toDewas = await post(W.za, '/api/admin/crm/call-plan/assign', { ids: [mine._id], ivrId: W.agent2 });
  assert.strictEqual(toDewas.status, 403, 'not their zone');
  const hidden = (await planOf(W.boss, 'user', today)).body.data.find((r) => !r.agent);
  assert.ok(hidden, 'there is a call nobody has been given');
  const r = await post(W.za, '/api/admin/crm/call-plan/assign', { ids: [hidden._id], ivrId: W.agent });
  assert.strictEqual(r.status, 404, 'a call the Super Admin has not handed over cannot be taken');
});

test('pointing a person at an Indore number from All Users also puts their open calls on it; Dewas never sees them', async () => {
  const today = istKey();
  await post(W.boss, '/api/admin/crm/people/assign-ivr', { userIds: [String(W.lead._id)], ivrAgentId: W.agent2 }); // a Dewas number
  assert.ok(!phonesOf(await planOf(W.za, 'user', today)).includes('9000000001'), 'on a Dewas number: not for the Indore admin');
  const moved = await post(W.boss, '/api/admin/crm/people/assign-ivr', { userIds: [String(W.lead._id)], ivrAgentId: W.agent });
  assert.ok(moved.body.data.movedCalls >= 1, JSON.stringify(moved.body));
  const za = await planOf(W.za, 'user', today);
  assert.ok(phonesOf(za).includes('9000000001'), 'the Indore admin now has the call');
  assert.ok(za.body.data.every((r) => r.agent && r.agent.number === '9811112222' || r.agent === null), 'and no call of another zone number');
  assert.ok(!za.body.data.some((r) => r.agent && r.agent.number === '9822223333'));
});

test("a number written in the sheet, or the person's default, is put on the call", async () => {
  const day = keyPlus(5);
  await uploadPlan(W.boss, await sheetBuffer([['Phone', 'Date', 'IVR Number'], ['9000000001', dmyOf(day), '9811112222']]), 'commit');
  const row = (await planOf(W.za, 'user', day)).body.data[0];
  assert.strictEqual(row.agent.number, '9811112222', 'the Indore admin sees the call the sheet gave to the Indore number');
  assert.strictEqual((await planOf(W.za, 'user', day, `&ivrAgentId=${W.agent2}`)).body.data.length, 0);

  const bad = await uploadPlan(W.boss, await sheetBuffer([['Phone', 'Date', 'IVR Number'], ['9000000001', dmyOf(day), '9000000000']]), 'preview');
  assert.match(bad.body.data.problemRows[0].problems.join(), /no IVR number/);

  // the default of a person is copied when their call is planned
  await post(W.boss, '/api/admin/crm/people/assign-ivr', { userIds: [String(W.lead._id)], ivrAgentId: W.agent });
  const later = keyPlus(6);
  await uploadPlan(W.boss, await sheetBuffer([['Phone', 'Date'], ['9000000001', dmyOf(later)]]), 'commit');
  assert.strictEqual((await planOf(W.boss, 'user', later)).body.data[0].agent.number, '9811112222');
});

test('the zone admin marks an assigned call done, and it is logged under them', async () => {
  const today = istKey();
  const entry = (await planOf(W.za, 'user', today, '&status=pending')).body.data.find((r) => r.agent);
  assert.ok(entry, 'there is an assigned call to ring');
  const done = await put(W.za, `/api/admin/crm/call-plan/${entry._id}`, { status: 'done', note: 'zone rang' });
  assert.strictEqual(done.status, 200, JSON.stringify(done.body));
  const log = await CrmActivity.findOne({ userId: entry.person._id, kind: 'call' }).sort({ createdAt: -1 }).lean();
  assert.ok(log && log.changes.some((c) => c.to === 'zone rang'));
  const other = (await planOf(W.boss, 'user', today)).body.data.find((r) => !r.agent);
  assert.ok(other, 'an unassigned call exists');
  assert.strictEqual((await put(W.za, `/api/admin/crm/call-plan/${other._id}`, { status: 'skipped' })).status, 404, 'an unassigned call cannot be touched');
});

test('a zone admin cannot make an IVR number, or use the sample sheet, outside what they may', async () => {
  const outside = await post(W.za, '/api/admin/crm/ivr', {
    name: 'Dewas Line 2', number: '9833334444', zoneId: String(W.dewas._id)
  });
  assert.ok([403, 404].includes(outside.status), `zone admin got ${outside.status}: ${JSON.stringify(outside.body)}`);

  const tpl = await get(W.boss, '/api/admin/crm/call-plan/template').buffer().parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.strictEqual(tpl.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tpl.body);
  const headings = wb.worksheets[0].getRow(1).values.filter(Boolean);
  assert.deepStrictEqual(headings.slice(0, 2), ['Phone*', 'Name'], 'the sample has no Type column');
});

test('removing an IVR number frees the people and vendors who were on it', async () => {
  const gone = await request(app).delete(`/api/admin/crm/ivr/${W.agent}`).set('Authorization', `Bearer ${W.boss}`);
  assert.strictEqual(gone.status, 200, JSON.stringify(gone.body));
  assert.strictEqual((await Vendor.findById(W.vIND).select('crm').lean()).crm.ivrAgentId, null, 'the vendor is unassigned, not deleted');
  const plan = await CallPlan.findOne({ subjectType: 'user', subjectId: W.lead._id, dayKey: keyPlus(5) }).lean();
  assert.strictEqual(plan.ivrAgentId, null, 'and a number written on a planned call is cleared');
});
