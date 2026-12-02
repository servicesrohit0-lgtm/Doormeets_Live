const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { settleJobPayout, settlementOf } = require('../services/paintingJobService');
const rulesCtl = require('../controllers/adminControllers/paintingPayoutRulesController');
const jobs = require('../controllers/paintingJobController');
const { findRule } = require('../utils/adminAccess/routeRules');
const { findGate } = require('../utils/adminAccess/approvalRules');
const PaintingJob = require('../models/PaintingJob');
const PaintingRateCard = require('../models/PaintingRateCard');
const Settings = require('../models/Settings');
const Transaction = require('../models/Transaction');
const Vendor = require('../models/Vendor');
const User = require('../models/User');

/**
 * The vendor gets a % of the labour cost (Admin > Settings > Painting Settings), the admin the rest.
 * Every tax and commission comes from the platform's own pages: SGST / CGST and Platform GST from
 * Financial Info; platform commission, level commission and TDS from Commission.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, req) => { const out = res(); await fn(req, out); return out; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const r2 = (n) => Math.round(n * 100) / 100;
const SUPER = { id: String(new mongoose.Types.ObjectId()), role: 'SUPER_ADMIN' };
const save = (body, user = SUPER) => call(rulesCtl.savePayoutRules, { user, body });

test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-payout-rules-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });
test.beforeEach(async () => {
  await Promise.all([PaintingRateCard.deleteMany({}), Settings.deleteMany({})]);
  await Settings.create({
    type: 'global', serviceGstPercentage: 18, tdsPercentage: 1, commissionPercentage: 10,
    commissionRates: { level1: 2, level2: 5, level3: 8 }, vendorTaxRatesByType: { unregistered: 5, registered: 18, composite: 6 }
  });
});

const mkVendor = (extra = {}) => Vendor.create({ name: `V${Math.random()}`, phone: ph(), approvalStatus: 'approved', isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 }, ...extra });
const mkJob = async (vendor, { total = 20000, labour = 8000, method = 'online' } = {}) => {
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  return PaintingJob.create({
    consultationId: new mongoose.Types.ObjectId(), quotationId: new mongoose.Types.ObjectId(), userId: user._id, vendorId: vendor._id,
    status: 'COMPLETED', totalAmount: total, labourAmount: labour,
    advance: { amount: total / 4, status: 'paid', method }, balance: { amount: (total * 3) / 4, status: 'paid', method }
  });
};
const addsUp = (s) => assert.strictEqual(r2(s.vendor.netPayout + s.material + s.platform.netProfit + s.taxes.total), s.total, 'vendor + material + admin + taxes = job total');

test('until the % is changed the vendor share is the whole labour', async () => {
  const s = await settlementOf(await mkJob(await mkVendor()), { quotation: null, vendor: { vendorType: 'unregistered' } });
  assert.strictEqual(s.vendor.share, 8000);
  assert.strictEqual(s.platform.share, 12000);
  addsUp(s);
});

test('20%: the vendor gets 20% of the labour, with the Commission and Financial Info rates cut from it', async () => {
  const out = await save({ vendorLabourPercent: '20' });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  const s = await settlementOf(await mkJob(await mkVendor()), { quotation: null, vendor: { vendorType: 'unregistered', currentLevel: 'L2' } });
  assert.strictEqual(s.vendor.share, 1600, '20% of 8000');
  assert.strictEqual(s.platform.labourShare, 6400, 'the other 80% of the labour');
  assert.strictEqual(s.platform.share, 18400);
  assert.strictEqual(s.platform.gstPercent, 18);
  assert.strictEqual(s.platform.gst, r2(18400 - (18400 * 100) / 118));
  assert.deepStrictEqual([s.vendor.sgst, s.vendor.cgst], [38.1, 38.1], '5% inside Rs 1600, in two equal heads (the platform-wide rounding)');
  const afterTax = r2(1600 - s.vendor.sgst - s.vendor.cgst);
  assert.strictEqual(s.vendor.platformCommission, r2(afterTax * 0.10), 'Commission > Platform Commission');
  assert.strictEqual(s.vendor.levelCommission, r2((afterTax - s.vendor.platformCommission) * 0.05), 'Commission > Level 2');
  assert.strictEqual(s.vendor.tds, r2((s.vendor.netBeforeTds * 1) / 100));
  assert.strictEqual(s.platform.netProfit, r2(18400 - s.platform.gst + s.vendor.platformCommission + s.vendor.levelCommission));
  addsUp(s);
});

test('a change on the Commission or Financial Info page applies to unsettled painting jobs', async () => {
  await save({ vendorLabourPercent: 20 });
  const job = await mkJob(await mkVendor());
  await Settings.updateOne({ type: 'global' }, { $set: { serviceGstPercentage: 12, tdsPercentage: 0, commissionPercentage: 0, 'commissionRates.level1': 0 } });
  const s = await settlementOf(job, { quotation: null, vendor: { vendorType: 'registered', currentLevel: 'L1' } });
  assert.strictEqual(s.platform.gstPercent, 12);
  assert.strictEqual(s.vendor.taxPercent, 18, 'the rate of a registered vendor');
  assert.strictEqual(s.vendor.platformCommission, 0);
  assert.strictEqual(s.vendor.levelCommission, 0);
  assert.strictEqual(s.vendor.tds, 0);
  addsUp(s);
});

test('settling pays the 20% and locks every figure; later changes do not touch it', async () => {
  await save({ vendorLabourPercent: 20 });
  const vendor = await mkVendor();
  const job = await mkJob(vendor);
  const out = await settleJobPayout(job);
  const before = await settlementOf(await PaintingJob.findById(job._id), { vendor });
  const p = (await PaintingJob.findById(job._id)).payout;
  assert.strictEqual(p.vendorShare, 1600);
  assert.strictEqual(p.labour, 8000);
  assert.strictEqual(p.vendorLabourPercent, 20);
  assert.strictEqual(p.vendorPlatformCommissionPercent, 10);
  assert.strictEqual(p.vendorLevelCommissionPercent, 8, 'a new vendor is Level 3');
  assert.strictEqual(p.vendorNet, out.N);
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.earnings, out.N);
  assert.strictEqual((await Transaction.findOne({ vendorId: vendor._id, type: 'tds_deduction' })).amount, p.vendorTds);

  await save({ vendorLabourPercent: 90 });
  await Settings.updateOne({ type: 'global' }, { $set: { serviceGstPercentage: 5, tdsPercentage: 10, commissionPercentage: 0 } });
  const after = await settlementOf(await PaintingJob.findById(job._id), { vendor });
  assert.deepStrictEqual(after.vendor, before.vendor);
  assert.deepStrictEqual(after.platform, before.platform);
  addsUp(after);

  const vendorView = await call(jobs.vendorGet, { params: { id: String(job._id) }, user: { id: vendor._id } });
  const seen = vendorView.body.data.payout;
  assert.ok(['platformShare', 'platformGst', 'platformGstPercent', 'platformNet'].every((k) => seen[k] === undefined), 'the vendor never sees the platform side');
  assert.strictEqual(seen.vendorShare, 1600);
});

test('cash job at 20%: the vendor keeps their earning and owes the admin the rest', async () => {
  await save({ vendorLabourPercent: 20 });
  const vendor = await mkVendor();
  const out = await settleJobPayout(await mkJob(vendor, { method: 'cash' }));
  assert.strictEqual(out.adminDue, r2(20000 - out.N));
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.dues, out.adminDue);
});

test('a job settled before the labour % existed still reads as 100% of the labour', async () => {
  const vendor = await mkVendor();
  const job = await mkJob(vendor);
  await PaintingJob.collection.updateOne({ _id: job._id }, { $set: { payout: { settled: true, total: 20000, vendorPercent: 40, vendorShare: 8000, vendorSgst: 190.48, vendorCgst: 190.47, vendorTds: 76.19, vendorNetBeforeTds: 7619.05, vendorNet: 7542.86, platformShare: 12000, platformGst: 1830.5, platformNet: 10169.5, creditedToWallet: 7542.86, adminDue: 0 } } });
  await save({ vendorLabourPercent: 20 });
  const s = await settlementOf(await PaintingJob.findById(job._id), { vendor });
  assert.strictEqual(s.vendor.labourPercent, 100);
  assert.strictEqual(s.vendor.share, 8000);
  assert.strictEqual(s.vendor.sgstPercent, null, 'the rate was not recorded then');
  assert.strictEqual(s.vendor.platformCommission, 0);
  assert.strictEqual(s.platform.netProfit, 10169.5);
  addsUp(s);
});

test('saving: values are checked, only what is sent changes, a zone admin without a role is refused', async () => {
  for (const body of [{ vendorLabourPercent: 101 }, { vendorLabourPercent: '' }, { vendorLabourPercent: 'abc' }, { advancePercent: -1 }]) {
    assert.strictEqual((await save(body)).statusCode, 400, JSON.stringify(body));
  }
  assert.strictEqual((await save({ vendorLabourPercent: 20 }, { id: SUPER.id, role: 'CITY_ADMIN' })).statusCode, 403);
  await save({ advancePercent: 30 });
  await save({ vendorLabourPercent: 20 });
  assert.deepStrictEqual((await call(rulesCtl.getPayoutRules, { user: SUPER })).body.data, { advancePercent: 30, vendorLabourPercent: 20, materialRelease: 'completion', vendorAdvancePercent: 0, locationCheck: true, locationRadiusM: 300 });
});

test('role permissions: saving needs Settings configure, and a change can be held for approval', async () => {
  const rule = findRule('PUT', '/api/admin/painting/payout-rules');
  assert.strictEqual(rule.pages, 'settings');
  assert.strictEqual(rule.action, 'configure');

  const hit = findGate('PUT', '/api/admin/painting/payout-rules');
  await save({ advancePercent: 10, vendorLabourPercent: 20 });
  assert.strictEqual(await hit.gate.describe({ body: { advancePercent: '10', vendorLabourPercent: '20' } }), null, 'nothing changed');
  const info = await hit.gate.describe({ body: { advancePercent: '10', vendorLabourPercent: '30' } });
  assert.deepStrictEqual(Object.keys(info.details), ['vendorLabourPercent']);
});
