const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { settleJobPayout, settlementOf } = require('../services/paintingJobService');
const jobs = require('../controllers/paintingJobController');
const PaintingJob = require('../models/PaintingJob');
const PaintingRateCard = require('../models/PaintingRateCard');
const Transaction = require('../models/Transaction');
const Vendor = require('../models/Vendor');
const Settings = require('../models/Settings');
const User = require('../models/User');

/**
 * The vendor is paid for a painting job once the work is complete and the customer has paid everything:
 * the earning (the LABOUR priced on the quotation, minus the vendor taxes) goes to the wallet, stays in
 * hand as cash, or is owed back to admin, depending on who holds the customer's money.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const r2 = (n) => Math.round(n * 100) / 100;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-payout-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const setup = async () => {
  const card = await PaintingRateCard.getCard();
  card.gstPercentage = 18; await card.save();
  // these tests are about where the money goes, so no commission here (see paintingPayoutRules.test.js for that)
  await Settings.updateOne({ type: 'global' }, { $set: { commissionPercentage: 0, commissionRates: { level1: 0, level2: 0, level3: 0 } } }, { upsert: true });
  const vendor = await Vendor.create({ name: `V${Math.random()}`, phone: ph(), approvalStatus: 'approved', isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  return { vendor, user };
};
// `labour` is what the quotation priced as the painter's labour — the vendor's whole payout.
const mkJob = (vendor, user, { total, labour, advance, balance, status = 'COMPLETED' }) => PaintingJob.create({
  consultationId: new mongoose.Types.ObjectId(), quotationId: new mongoose.Types.ObjectId(), userId: user._id, vendorId: vendor._id, status, totalAmount: total, labourAmount: labour,
  advance: { amount: advance.amount, status: advance.status || 'paid', method: advance.method || '' },
  balance: { amount: balance.amount, status: balance.status || 'paid', method: balance.method || '' }
});

test('all cash: the vendor keeps their earning in hand and owes admin the rest (wallet dues)', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'cash' }, balance: { amount: 600, method: 'cash' } });
  const out = await settleJobPayout(job);
  assert.ok(out, 'settled');
  const j = await PaintingJob.findById(job._id);
  assert.strictEqual(j.payout.settled, true);
  assert.strictEqual(j.payout.vendorShare, 800, 'the labour on the quotation');
  assert.ok(j.payout.vendorNet > 0 && j.payout.vendorNet <= 800, 'net of the vendor taxes');
  assert.strictEqual(j.payout.heldByVendor, 1000);
  assert.strictEqual(j.payout.creditedToWallet, 0);
  assert.strictEqual(j.payout.adminDue, r2(1000 - j.payout.vendorNet), 'the vendor holds more than their earning');
  const v = await Vendor.findById(vendor._id);
  assert.strictEqual(v.wallet.dues, j.payout.adminDue);
  assert.strictEqual(v.wallet.credits, 0, 'cash earnings are not added to the withdrawable wallet');
  assert.strictEqual(v.wallet.totalCashCollected, 1000);
  const tx = await Transaction.find({ vendorId: vendor._id });
  assert.ok(tx.some((t) => t.type === 'cash_collection' && t.amount === j.payout.adminDue && /painting job/i.test(t.description)));
  assert.ok(tx.some((t) => t.type === 'earnings_credit' && /not added to wallet/i.test(t.description)));
});

test('advance online + balance cash: the platform owes the vendor the difference, credited to the wallet', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'online' }, balance: { amount: 600, method: 'cash' } });
  await settleJobPayout(job);
  const j = await PaintingJob.findById(job._id);
  const N = j.payout.vendorNet;
  assert.strictEqual(j.payout.heldByPlatform, 400);
  assert.strictEqual(j.payout.heldByVendor, 600);
  assert.strictEqual(j.payout.cashKept, 600, 'the 600 cash is already in hand');
  assert.strictEqual(j.payout.creditedToWallet, r2(N - 600), 'the rest of the earning comes to the wallet');
  assert.strictEqual(j.payout.adminDue, 0);
  const v = await Vendor.findById(vendor._id);
  assert.strictEqual(v.wallet.earnings, j.payout.creditedToWallet);
  assert.ok(v.wallet.credits > 0);
  assert.strictEqual(v.wallet.dues, 0);
  const tx = await Transaction.find({ vendorId: vendor._id, type: 'earnings_credit' });
  assert.ok(tx.some((t) => t.amount === j.payout.creditedToWallet && t.metadata?.addedToWallet === true && t.metadata?.paintingJobId === String(job._id)));
});

test('everything online: the whole earning goes to the wallet', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 2000, labour: 1400, advance: { amount: 500, method: 'online' }, balance: { amount: 1500, method: 'online' } });
  await settleJobPayout(job);
  const j = await PaintingJob.findById(job._id);
  assert.strictEqual(j.payout.vendorShare, 1400, 'the labour on the quotation is what is used');
  assert.strictEqual(j.payout.creditedToWallet, j.payout.vendorNet);
  assert.strictEqual(j.payout.cashKept, 0);
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.earnings, j.payout.vendorNet);
});

test('paid once only; not before the customer has paid; later rate changes do not alter a settled job', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'online' }, balance: { amount: 600, status: 'pending' } });
  assert.strictEqual(await settleJobPayout(job), null, 'the balance is still to come');
  await PaintingJob.updateOne({ _id: job._id }, { $set: { 'balance.status': 'paid', 'balance.method': 'online' } });
  assert.ok(await settleJobPayout(job));
  assert.strictEqual(await settleJobPayout(job), null, 'a second call changes nothing');
  const v1 = await Vendor.findById(vendor._id);

  const j = await PaintingJob.findById(job._id);
  // even re-priced with a different labour figure, a settled job keeps what it was paid with
  const st = await settlementOf(j, { quotation: { labourSummary: { total: 100 } }, vendor: v1 });
  assert.strictEqual(st.vendor.share, 800, 'the settled job keeps the figures it was paid with');
  assert.ok(st.settled && st.settled.creditedToWallet > 0);
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.earnings, v1.wallet.earnings);
});

test('the flow: collecting the balance in cash is what triggers the payout', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'online' }, balance: { amount: 600, status: 'pending' } });
  const out = res();
  await jobs.vendorCollectCash({ params: { id: String(job._id) }, user: { id: vendor._id }, body: {} }, out);
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
  assert.strictEqual((await PaintingJob.findById(job._id)).payout.settled, true);
  const vendorView = res();
  await jobs.vendorGet({ params: { id: String(job._id) }, user: { id: vendor._id } }, vendorView);
  assert.strictEqual(vendorView.body.data.payout.platformNet, undefined, 'the vendor never sees the platform share');
  assert.ok(vendorView.body.data.payout.vendorNet > 0);
});

test('the vendor is paid only after ALL the visit days are done', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'online' }, balance: { amount: 600, method: 'online' } });
  await PaintingJob.updateOne({ _id: job._id }, { $set: { visits: [
    { date: new Date(), dayKey: '2099-01-10', status: 'done' },
    { date: new Date(), dayKey: '2099-01-12', status: 'scheduled' }
  ] } });
  assert.strictEqual(await settleJobPayout(job), null, 'a visit day is still to be done');
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.earnings, 0);
  await PaintingJob.updateOne({ _id: job._id }, { $set: { 'visits.$[].status': 'done' } });
  assert.ok(await settleJobPayout(job), 'all visits done and everything paid');
  assert.ok((await Vendor.findById(vendor._id)).wallet.earnings > 0);
});

test('painting payout: 1% TDS is withheld from the vendor earning (after SGST / CGST) and recorded', async () => {
  const { vendor, user } = await setup();
  const job = await mkJob(vendor, user, { total: 1000, labour: 800, advance: { amount: 400, method: 'online' }, balance: { amount: 600, method: 'online' } });
  await settleJobPayout(job);
  const j = await PaintingJob.findById(job._id);
  assert.ok(j.payout.vendorTds > 0, 'TDS withheld');
  assert.strictEqual(j.payout.vendorTds, r2(j.payout.vendorNetBeforeTds * 0.01), '1% of the earning after SGST / CGST');
  assert.strictEqual(j.payout.vendorNet, r2(j.payout.vendorNetBeforeTds - j.payout.vendorTds), 'the payout is net of the TDS');
  assert.strictEqual((await Vendor.findById(vendor._id)).wallet.earnings, j.payout.vendorNet);
  const tx = await Transaction.find({ vendorId: vendor._id, type: 'tds_deduction' });
  assert.strictEqual(tx.length, 1); assert.strictEqual(tx[0].amount, j.payout.vendorTds);
});
