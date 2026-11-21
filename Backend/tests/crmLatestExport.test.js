const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../models/User');
const { exportPeople, markExported, syncPerson } = require('../controllers/adminControllers/crmImportController');
const ExcelJS = require('exceljs');

/** "Latest info" export: new + changed people only; the ones already sent stay out until they change. */
let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'crm-latest-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const run = async (fn, query = {}, params = {}) => {
  const chunks = []; let json; const headers = {};
  const res = { setHeader: (k, v) => { headers[k] = v; }, status() { return this; }, json(b) { json = b; return this; }, send(b) { chunks.push(b); return this; }, end(b) { if (b) chunks.push(b); return this; }, write(b) { chunks.push(b); return true; }, on() { return this; }, once() { return this; }, emit() { return true; } };
  await fn({ query: { segment: 'users', ...query }, params, user: { role: 'SUPER_ADMIN', _id: new mongoose.Types.ObjectId() }, admin: { role: 'SUPER_ADMIN' } }, res);
  return { headers, json, chunks };
};
const phonesIn = async (query) => {
  const { PassThrough } = require('stream');
  const sink = new PassThrough(); const bufs = []; sink.on('data', (c) => bufs.push(c));
  sink.setHeader = () => {}; sink.status = () => sink; sink.json = () => sink;
  const done = new Promise((r) => sink.on('end', r));
  await require('../controllers/adminControllers/crmImportController').exportPeople({ query: { segment: 'users', ...query }, params: {}, user: { role: 'SUPER_ADMIN', _id: new mongoose.Types.ObjectId() } }, sink);
  await done;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.concat(bufs));
  const out = []; wb.worksheets[0].eachRow((row, n) => { if (n > 1) out.push(String(row.getCell(2).value)); });
  return out;
};

test('changes are tracked by the model hooks, and only for sheet fields', async () => {
  const u = await User.create({ name: 'A', phone: ph(), isActive: true });
  assert.ok(u.crm.changedAt, 'a new person counts as changed');
  await User.updateOne({ _id: u._id }, { $set: { 'crm.exportedAt': new Date(), 'crm.changedAt': new Date(Date.now() - 1000) } });
  await User.updateOne({ _id: u._id }, { $set: { loyaltyPoints: 50 } });
  let fresh = await User.findById(u._id).lean();
  assert.ok(new Date(fresh.crm.changedAt) < new Date(fresh.crm.exportedAt), 'loyalty points do not count as a change');
  await User.updateOne({ _id: u._id }, { $set: { 'crm.note': 'called, will book Friday' } });
  fresh = await User.findById(u._id).lean();
  assert.ok(new Date(fresh.crm.changedAt) > new Date(fresh.crm.exportedAt), 'a note counts as a change');
});

test('sync puts a person back in the next Latest export; mark-exported baselines the list', async () => {
  const u = await User.create({ name: 'B', phone: ph(), isActive: true });
  const r = await run(markExported);
  assert.ok(r.json.count >= 1);
  let fresh = await User.findById(u._id).lean();
  assert.ok(new Date(fresh.crm.exportedAt) >= new Date(fresh.crm.changedAt), 'shared');
  await new Promise((x) => setTimeout(x, 15));
  await run(syncPerson, {}, { id: String(u._id) });
  fresh = await User.findById(u._id).lean();
  assert.ok(new Date(fresh.crm.changedAt) > new Date(fresh.crm.exportedAt), 'sync = changed again');
});

test('Latest export: first time everyone, then only new / changed people; Export all always has everyone', async () => {
  const a = await User.create({ name: 'C1', phone: ph(), isActive: true });
  const b = await User.create({ name: 'C2', phone: ph(), isActive: true });
  const first = await phonesIn({ mode: 'latest' });
  assert.ok(first.includes(a.phone) && first.includes(b.phone));
  assert.deepStrictEqual(await phonesIn({ mode: 'latest' }), [], 'nothing changed since: nothing to send');
  await new Promise((x) => setTimeout(x, 15));
  await User.updateOne({ _id: b._id }, { $set: { 'crm.note': 'interested in AC service' } });
  const c = await User.create({ name: 'C3', phone: ph(), isActive: true });
  const next = await phonesIn({ mode: 'latest' });
  assert.deepStrictEqual(next.sort(), [b.phone, c.phone].sort(), 'only the edited and the new person');
  const all = await phonesIn({ mode: 'all' });
  assert.ok(all.includes(a.phone) && all.includes(b.phone) && all.includes(c.phone), 'Export all has everyone');
  assert.deepStrictEqual(await phonesIn({ mode: 'latest' }), [], 'Export all did not use up the changes... and latest already sent them');
});
