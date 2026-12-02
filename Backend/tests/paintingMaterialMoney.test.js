const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintingJob = require('../models/PaintingJob');
const PaintBrand = require('../models/PaintBrand');
const PaintColor = require('../models/PaintColor');
const PaintingRateCard = require('../models/PaintingRateCard');
const Settings = require('../models/Settings');
const Transaction = require('../models/Transaction');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const { calculateInclusiveGST } = require('../utils/gstCalculator');
const payoutRules = require('../controllers/adminControllers/paintingPayoutRulesController');
const adminPainting = require('../controllers/adminControllers/paintingController');
const { createQuotation, getBrandsForVendor, getExtras } = require('../controllers/vendorControllers/paintingQuotationController');
const jobs = require('../controllers/paintingJobController');
const { openJobForAcceptedQuote, settleJobPayout, settlementOf, releaseMaterialAtAdvance, releaseVendorAdvance, recoverVendorAdvance } = require('../services/paintingJobService');

/**
 * The whole money flow of a painting quotation:
 *   material (paint, colour, putty, primer)  -> nobody's profit, no tax, passed to the vendor for the shop
 *   labour (also the labour INSIDE the seepage and crack seal prices) -> the vendor's %, the rest admin's
 *   door & window paint, the rest of seepage / crack seal, add-ons -> admin, with GST
 *   any discount -> out of admin's share
 * plus a brand's description, and a brand tier's own exterior rate used in an "Add exterior" block.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const call = async (fn, req) => { const out = res(); await fn(req, out); return out; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const r2 = (n) => Math.round(n * 100) / 100;
const wall = (name, w, h, extra) => ({ name, width: w, height: h, paintingRequired: true, deductions: {}, ...extra });

let brand; let tierId; let blueId; let enamelId; let addOnId;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'painting-material-money' });
  await Settings.create({ type: 'global', serviceGstPercentage: 18, tdsPercentage: 1, commissionPercentage: 0, commissionRates: { level1: 0, level2: 0, level3: 0 }, vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 } });
  const card = await PaintingRateCard.getCard();
  card.payoutRules = { vendorLabourPercent: 20 };
  await card.save();

  const rates = await call(adminPainting.updateRateCard, { user: {}, body: {
    puttySingleRate: 5, primerSingleRate: 4, seepageRatePerSqft: 10, seepageLabourRatePerSqft: 2,
    crackSealPrice: 200, crackSealCoverageSqft: 50, crackSealLabourRatePerSqft: 1,
    openingPaints: [{ name: 'Enamel', pricePerSqft: 30 }], vendorAddOns: [{ name: 'Masking', price: 500, unit: 'FIXED' }]
  } });
  assert.strictEqual(rates.statusCode, 200, JSON.stringify(rates.body));
  enamelId = String(rates.body.data.openingPaints[0]._id);
  addOnId = String(rates.body.data.vendorAddOns[0]._id);

  const made = await call(adminPainting.createBrand, { user: {}, body: {
    name: 'Asian Paint', description: 'Washable paint with a 5 year warranty', labour: { ratePerSqft: 8 },
    tiers: [{ name: 'Economy', ratePerSqft: 10, packs: [{ size: 1, unit: 'L', coverageSqft: 200 }], exterior: { ratePerSqft: 15, labourRatePerSqft: 6, packs: [{ size: 1, unit: 'L', coverageSqft: 100 }] } }]
  } });
  assert.strictEqual(made.statusCode, 201, JSON.stringify(made.body));
  brand = await PaintBrand.findById(made.body.data._id).lean();
  tierId = String(brand.tiers[0]._id);
  blueId = String((await PaintColor.create({ brandId: brand._id, name: 'Blue', code: 'BL1', ratePerSqft: 4 }))._id);
});
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('the admin settings are checked: labour cannot be more than the price it sits in; exterior needs a rate', async () => {
  const tooMuch = await call(adminPainting.updateRateCard, { user: {}, body: { seepageLabourRatePerSqft: 11 } });
  assert.strictEqual(tooMuch.statusCode, 400);
  const crack = await call(adminPainting.updateRateCard, { user: {}, body: { crackSealLabourRatePerSqft: 5 } });
  assert.strictEqual(crack.statusCode, 400, 'Rs 200 per 50 sq ft is Rs 4 per sq ft');
  assert.strictEqual((await PaintingRateCard.getCard()).seepageLabourRatePerSqft, 2);
  const bad = await call(adminPainting.updateBrand, { params: { id: String(brand._id) }, user: {}, body: { name: brand.name, tiers: [{ _id: tierId, name: 'Economy', ratePerSqft: 10, exterior: { ratePerSqft: '' } }] } });
  assert.strictEqual(bad.statusCode, 400);
});

test('the vendor sees the description, and the tier with an exterior rate among the exterior paints', async () => {
  const vendorId = new mongoose.Types.ObjectId();
  const brands = await call(getBrandsForVendor, { user: { id: vendorId }, query: {} });
  assert.strictEqual(brands.body.data[0].description, 'Washable paint with a 5 year warranty');
  const extras = await call(getExtras, { user: { id: vendorId } });
  assert.deepStrictEqual(extras.body.data.exteriorPaints.map((p) => [String(p._id), p.name, p.ratePerSqft, p.labourRatePerSqft]), [[tierId, 'Asian Paint Economy', 15, 6]]);
});

test('material list: each colour has its own line and packs; a wall with no colour is listed separately', async () => {
  const black = String((await PaintColor.create({ brandId: brand._id, name: 'Black', code: 'BK1', hex: '#000000', ratePerSqft: 0 }))._id);
  const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');
  const out = await buildSimpleQuoteInputs([{ name: 'Hall', brandId: String(brand._id), tierId, walls: [
    wall('Blue wall', 10, 10, { colorId: blueId, paintCoats: 2 }),
    wall('Black wall', 10, 10, { colorId: black, paintCoats: 2 }),
    wall('Second black wall', 10, 10, { colorId: black, paintCoats: 2 }),
    wall('Plain wall', 10, 5, { paintCoats: 2 })
  ] }], await PaintingRateCard.getCard());
  const paint = out.materialList.rows.filter((r) => r.group === 'paint').map((r) => [r.name, r.detail, r.areaSqft, r.quantity, r.colorHex ?? null]);
  const byName = (a, b) => (a[0] < b[0] ? -1 : 1);
  assert.deepStrictEqual(paint.sort(byName), [
    ['Asian Paint Economy', 'Wall paint · colour not selected', 100, 1, null],
    ['Asian Paint Economy – Black (BK1)', 'Wall paint', 400, 2, '#000000'],
    ['Asian Paint Economy – Blue (BL1)', 'Wall paint', 200, 1, '']
  ]);
  assert.strictEqual(out.rooms[0].materialList.rows.filter((r) => r.group === 'paint').length, 3, 'the same split room by room');
});

/** A quotation: one room (blue wall, a painted door, seepage + crack seal), one exterior face, one add-on. */
const quote = async (discount = { type: 'NONE', value: 0 }) => {
  const vendor = await Vendor.create({ name: 'Painter', phone: ph(), approvalStatus: 'approved', isActive: true, wallet: { credits: 0, dues: 0, earnings: 0, totalCashCollected: 0 } });
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const consultation = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, status: 'INSPECTION_IN_PROGRESS', propertyType: '1BHK', address: { fullAddress: 'x', city: 'Indore' } });
  const created = await call(createQuotation, { user: { id: vendor._id }, body: {
    consultationId: String(consultation._id), discount, extraAddOns: [{ addOnId }],
    rooms: [
      { name: 'Hall', scope: 'INTERIOR', brandId: String(brand._id), tierId, finishMode: 'WALL', walls: [wall('W1', 10, 10, {
        puttyCoats: 1, primerCoats: 1, paintCoats: 2, colorId: blueId,
        deductions: { doors: [{ width: 2, height: 5, paintId: enamelId }] },
        seepage: { enabled: true, width: 10, height: 5, crackSealArea: 20 }
      })] },
      { name: 'Exterior', blockType: 'EXTERIOR', scope: 'EXTERIOR', exteriorPaintId: tierId, finishMode: 'WALL', walls: [wall('Front', 20, 10, { paintCoats: 2 })] }
    ]
  } });
  assert.ok([200, 201].includes(created.statusCode), JSON.stringify(created.body));
  const quotation = await PaintingQuotation.findOne({ consultationId: consultation._id }).lean();
  return { vendor, user, consultation, quotation };
};

// Hall: 90 sq ft painted (100 less the 10 sq ft door). Exterior: 200 sq ft.
const MATERIAL = 90 * 10 /* paint */ + 90 * 4 /* blue */ + 90 * 5 /* putty */ + 90 * 4 /* primer */ + 200 * 15; /* exterior paint */
const BILLED_LABOUR = 90 * 2 * 8 + 90 * 8 + 90 * 8 + 200 * 2 * 6;
const INSIDE_LABOUR = 50 * 2 /* seepage */ + 20 * 1; /* crack seal */
const LABOUR = BILLED_LABOUR + INSIDE_LABOUR;
const OTHER = 10 * 30 /* door */ + 50 * 10 /* seepage */ + 20 * 4 /* crack seal */ + 500; /* masking */

test('the bill: labour inside seepage / crack seal does not raise the price, and counts as labour', async () => {
  const { quotation: q } = await quote();
  assert.strictEqual(q.summary.grandTotal, MATERIAL + BILLED_LABOUR + OTHER);
  assert.strictEqual(q.labourSummary.total, LABOUR);
  assert.strictEqual(q.labourSummary.seepage, 100);
  assert.strictEqual(q.labourSummary.crackSeal, 20);
  const [hall, ext] = q.rooms;
  assert.deepStrictEqual([hall.cost.seepage, hall.cost.labourSeepage, hall.cost.crackSeal, hall.cost.labourCrackSeal], [400, 100, 60, 20]);
  assert.strictEqual(hall.pricing.brandDescription, 'Washable paint with a 5 year warranty');
  assert.deepStrictEqual([ext.pricing.brandName, ext.pricing.ratePerSqft, ext.pricing.cost], ['Asian Paint Economy', 15, 3000]);
  assert.ok(q.materialList.rows.some((r) => r.name === 'Asian Paint Economy' && r.areaSqft === 400 && r.quantity === 4), 'the exterior coverage (1 L = 100 sq ft) is used outside');
  const blue = q.materialList.rows.find((r) => r.name === 'Asian Paint Economy – Blue (BL1)');
  assert.deepStrictEqual([blue.areaSqft, blue.colorName, blue.colorCode], [180, 'Blue', 'BL1'], 'the wall paint is listed under its colour (90 sq ft x 2 coats)');
});

test('the split: material untaxed to the vendor, vendor % of all labour, the rest to admin with GST', async () => {
  const { vendor, quotation: q } = await quote();
  const s = await settlementOf({ totalAmount: q.summary.grandTotal, advance: {}, balance: {}, status: 'COMPLETED', payout: {} }, { quotation: q, vendor });
  assert.strictEqual(s.material, MATERIAL);
  assert.strictEqual(s.vendor.share, r2(LABOUR * 0.2));
  assert.strictEqual(s.platform.labourShare, r2(LABOUR * 0.8));
  assert.strictEqual(s.platform.otherShare, r2(OTHER - INSIDE_LABOUR), 'door, add-on and what is left of seepage and crack seal');
  assert.strictEqual(s.platform.share, r2(s.total - s.vendor.share - MATERIAL));
  assert.strictEqual(s.platform.gst, calculateInclusiveGST(s.platform.share, 18).totalGST, 'GST on the admin share only, none on the material');
  assert.strictEqual(s.vendorReceives, r2(s.vendor.netPayout + MATERIAL));
  assert.strictEqual(r2(s.vendor.netPayout + s.material + s.platform.netProfit + s.taxes.total), s.total);
});

test('a discount comes out of the admin share only', async () => {
  const full = await quote();
  const off = await quote({ type: 'FLAT', value: 300 });
  const split = async ({ vendor, quotation: q }) => settlementOf({ totalAmount: q.summary.grandTotal, advance: {}, balance: {}, status: 'COMPLETED', payout: {} }, { quotation: q, vendor });
  const [a, b] = [await split(full), await split(off)];
  assert.strictEqual(r2(a.total - b.total), 300);
  assert.strictEqual(b.material, a.material);
  assert.strictEqual(b.vendor.netPayout, a.vendor.netPayout);
  assert.strictEqual(r2(a.platform.share - b.platform.share), 300);
});

const pay = async (method) => {
  const data = await quote();
  const job = await openJobForAcceptedQuote({ consultation: data.consultation, quotation: data.quotation, userName: 'Cust' });
  assert.strictEqual(job.materialAmount, MATERIAL);
  await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'COMPLETED', vendorId: data.vendor._id, advance: { amount: 1000, status: 'paid', method }, balance: { amount: job.totalAmount - 1000, status: 'paid', method } } });
  const out = await settleJobPayout(job);
  assert.ok(out, 'settled');
  return { ...data, out, job: await PaintingJob.findById(job._id), wallet: (await Vendor.findById(data.vendor._id)).wallet, lines: await Transaction.find({ vendorId: data.vendor._id }) };
};

test('online job: earning and material money both reach the wallet, on separate ledger lines', async () => {
  const { out, job, wallet, lines, vendor } = await pay('online');
  assert.strictEqual(out.M, MATERIAL);
  assert.strictEqual(out.credit, r2(out.N + MATERIAL));
  assert.strictEqual(wallet.earnings, out.credit);
  assert.strictEqual(wallet.dues, 0);
  assert.strictEqual(lines.find((t) => t.type === 'earnings_credit').amount, out.N, 'the material is not counted as an earning');
  assert.strictEqual(lines.find((t) => t.type === 'material_money').amount, MATERIAL);
  assert.strictEqual(job.payout.materialAmount, MATERIAL);
  const again = await settlementOf(job, { vendor });
  assert.strictEqual(again.material, MATERIAL);
  assert.strictEqual(r2(again.vendor.netPayout + again.material + again.platform.netProfit + again.taxes.total), again.total);
});

test('cash job: the vendor keeps earning + material and owes admin the rest', async () => {
  const { out, job, wallet, lines } = await pay('cash');
  assert.strictEqual(out.credit, 0);
  assert.strictEqual(out.cashKept, r2(out.N + MATERIAL));
  assert.strictEqual(out.adminDue, r2(job.totalAmount - out.N - MATERIAL));
  assert.strictEqual(wallet.dues, out.adminDue);
  assert.strictEqual(lines.find((t) => t.type === 'material_money').metadata.addedToWallet, false);
});

const releaseWhen = async (materialRelease) => {
  const out = await call(payoutRules.savePayoutRules, { user: { id: String(new mongoose.Types.ObjectId()), role: 'SUPER_ADMIN' }, body: { materialRelease } });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
};
/** A job offered to the vendor with the advance already paid; the vendor then accepts it. */
const accepted = async ({ advance = 1000, method = 'online' } = {}) => {
  const data = await quote();
  const job = await openJobForAcceptedQuote({ consultation: data.consultation, quotation: data.quotation, userName: 'Cust' });
  await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'OFFERED', offeredVendorIds: [data.vendor._id], advance: { amount: advance, status: 'paid', method }, balance: { amount: job.totalAmount - advance, status: 'none' } } });
  const res = await call(jobs.vendorAccept, { params: { id: job._id }, user: { id: data.vendor._id } });
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  return { ...data, job: await PaintingJob.findById(job._id) };
};
const walletOf = async (vendor) => (await Vendor.findById(vendor._id)).wallet;
const finish = async (job, method) => {
  await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'COMPLETED', 'balance.status': 'paid', 'balance.method': method } });
  return settleJobPayout(job._id);
};

test('material money with the final payout (default): nothing moves at the advance', async () => {
  await releaseWhen('completion');
  const { vendor, job } = await accepted();
  assert.strictEqual((await walletOf(vendor)).earnings, 0);
  assert.strictEqual(job.materialAdvance.amount, 0);
});

test('material money with the advance: up to the advance, once; the rest with the payout', async () => {
  await releaseWhen('advance');
  const { vendor, job } = await accepted({ advance: 1000 });
  assert.ok(MATERIAL > 1000);
  assert.strictEqual(job.materialAdvance.amount, 1000, 'never more than the advance received');
  assert.strictEqual((await walletOf(vendor)).earnings, 1000);
  assert.strictEqual(await releaseMaterialAtAdvance(job._id), null, 'a second call gives nothing');
  const preview = await settlementOf(job, { quotation: null, vendor });
  assert.strictEqual(preview.materialGiven, 1000);
  assert.strictEqual(preview.vendorOwesPlatform, r2(-(preview.vendorReceives - 1000)));

  const out = await finish(job, 'online');
  assert.strictEqual(out.credit, r2(out.N + MATERIAL - 1000), 'only what is left');
  assert.strictEqual((await walletOf(vendor)).earnings, r2(out.N + MATERIAL), 'in all: earning + material, no more');
  const paid = (await PaintingJob.findById(job._id)).payout;
  assert.deepStrictEqual([paid.materialEarly, paid.creditedToWallet, paid.adminDue], [1000, r2(out.N + MATERIAL), 0]);
  const material = await Transaction.find({ vendorId: vendor._id, type: 'material_money' });
  assert.strictEqual(r2(material.reduce((t, x) => t + x.amount, 0)), MATERIAL);
});

test('a big advance gives all the material at once; a cash balance then settles correctly', async () => {
  await releaseWhen('advance');
  const { vendor, job } = await accepted({ advance: MATERIAL + 500 });
  assert.strictEqual(job.materialAdvance.amount, MATERIAL);
  const out = await finish(job, 'cash');
  const cash = job.totalAmount - (MATERIAL + 500);
  assert.strictEqual(out.credit, r2(Math.max(0, out.N - cash)));
  assert.strictEqual(out.adminDue, r2(Math.max(0, cash - out.N)), 'the material already given is not left in the cash too');
  const wallet = await walletOf(vendor);
  assert.strictEqual(r2(wallet.earnings + cash - wallet.dues), r2(out.N + MATERIAL), 'net, the vendor has earning + material');
});

test('an advance recorded offline is left to the final payout; bad setting values are refused', async () => {
  await releaseWhen('advance');
  const { vendor, job } = await accepted({ method: 'offline' });
  assert.strictEqual(job.materialAdvance.amount, 0);
  assert.strictEqual((await walletOf(vendor)).earnings, 0);
  const bad = await call(payoutRules.savePayoutRules, { user: { role: 'SUPER_ADMIN' }, body: { materialRelease: 'now' } });
  assert.strictEqual(bad.statusCode, 400);
  await releaseWhen('completion');
});

const setRules = async (body) => {
  const out = await call(payoutRules.savePayoutRules, { user: { role: 'SUPER_ADMIN' }, body });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
};
/** The vendor adds nothing but today's report, through the real handler. */
const reportFirstDay = async (job, vendor) => {
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  await PaintingJob.updateOne({ _id: job._id }, { $set: { visits: [{ date: new Date(), dayKey: today, status: 'scheduled' }], painters: [{ name: 'Ravi', phone: '9876543210', aadhaarNumber: '123412341234', aadhaarPhoto: 'a.jpg' }] } });
  const seen = await call(jobs.vendorGet, { params: { id: String(job._id) }, user: { id: vendor._id } });
  const visitId = (await PaintingJob.findById(job._id)).visits[0]._id;
  const areas = seen.body.data.workAreas.flatMap((r) => r.walls.map((w) => ({ room: r.room, wall: w })));
  const out = await call(jobs.vendorReport, { params: { id: String(job._id), visitId: String(visitId) }, user: { id: vendor._id }, files: [{ path: 'day1.jpg' }], body: { tasks: JSON.stringify([seen.body.tasks[0]]), areas: JSON.stringify(areas), progressPercent: '30' } });
  assert.strictEqual(out.statusCode, 200, JSON.stringify(out.body));
};

test('vendor advance: nothing at accept, the set % after the first day report, once; the rest at the end', async () => {
  await setRules({ materialRelease: 'completion', vendorAdvancePercent: '20' });
  const { vendor, job } = await accepted({ advance: 5000 });
  assert.strictEqual((await walletOf(vendor)).earnings, 0, 'accepting is not enough');
  assert.strictEqual(await releaseVendorAdvance(job._id), null, 'no work reported yet');

  await reportFirstDay(job, vendor);
  const after = await PaintingJob.findById(job._id);
  const preview = await settlementOf(after, { quotation: await PaintingQuotation.findById(after.quotationId).lean(), vendor });
  const expected = r2(preview.vendor.netPayout * 0.2);
  assert.ok(expected > 0);
  assert.strictEqual(after.vendorAdvance.amount, expected);
  assert.strictEqual(preview.advanceGiven, expected);
  assert.strictEqual((await walletOf(vendor)).earnings, expected);
  assert.strictEqual(await releaseVendorAdvance(job._id), null, 'a second report gives nothing more');

  await PaintingJob.updateOne({ _id: job._id }, { $set: { 'visits.$[].status': 'done' } });
  const out = await finish(after, 'online');
  assert.strictEqual(out.credit, r2(out.N + MATERIAL - expected));
  assert.strictEqual((await walletOf(vendor)).earnings, r2(out.N + MATERIAL), 'in all: earning + material, no more');
  assert.strictEqual((await PaintingJob.findById(job._id)).payout.earningEarly, expected);
  assert.strictEqual(await recoverVendorAdvance(job._id), null, 'a completed job is never recovered');
});

test('vendor advance comes out of what the material money left of the customer advance', async () => {
  await setRules({ materialRelease: 'advance', vendorAdvancePercent: 100 });
  const { vendor, job } = await accepted({ advance: MATERIAL + 50 });
  await reportFirstDay(job, vendor);
  assert.strictEqual((await PaintingJob.findById(job._id)).vendorAdvance.amount, 50);
  assert.strictEqual((await walletOf(vendor)).earnings, r2(MATERIAL + 50), 'never more than the customer paid in advance');
});

test('a cancelled job: the vendor advance becomes the vendor due, once', async () => {
  await setRules({ materialRelease: 'completion', vendorAdvancePercent: 20 });
  const { vendor, job } = await accepted({ advance: 5000 });
  await reportFirstDay(job, vendor);
  const given = (await PaintingJob.findById(job._id)).vendorAdvance.amount;
  assert.strictEqual(await recoverVendorAdvance(job._id), null, 'not cancelled');
  await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'CANCELLED' } });
  assert.deepStrictEqual(await recoverVendorAdvance(job._id), { amount: given });
  assert.strictEqual(await recoverVendorAdvance(job._id), null);
  assert.strictEqual((await walletOf(vendor)).dues, given);
  const line = await Transaction.find({ vendorId: vendor._id, 'metadata.type': 'painting_advance_recovery' });
  assert.strictEqual(line.length, 1);
  const view = await settlementOf(await PaintingJob.findById(job._id), { vendor });
  assert.deepStrictEqual([view.advanceGiven, view.advanceRecovered], [0, true]);
});

test('vendor advance off, or an offline customer advance: nothing early', async () => {
  await setRules({ vendorAdvancePercent: 0, materialRelease: 'completion' });
  const off = await accepted({ advance: 5000 });
  await reportFirstDay(off.job, off.vendor);
  assert.strictEqual((await walletOf(off.vendor)).earnings, 0);
  await setRules({ vendorAdvancePercent: 20 });
  const offline = await accepted({ advance: 5000, method: 'offline' });
  await reportFirstDay(offline.job, offline.vendor);
  assert.strictEqual((await walletOf(offline.vendor)).earnings, 0);
  await setRules({ vendorAdvancePercent: 0 });
});

/** An accepted job whose advance is unpaid; admin then records it as paid outside the app. */
const markedOffline = async (receivedBy, kind = 'advance') => {
  const data = await quote();
  const job = await openJobForAcceptedQuote({ consultation: data.consultation, quotation: data.quotation, userName: 'Cust' });
  await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'SCHEDULED', vendorId: data.vendor._id, advance: { amount: 5000, status: 'pending' }, balance: { amount: job.totalAmount - 5000, status: 'none' } } });
  const mark = (body, k = kind) => call(jobs.adminMarkPaid, { params: { id: job._id, kind: k }, user: { id: String(new mongoose.Types.ObjectId()), role: 'SUPER_ADMIN' }, body });
  return { ...data, job, mark };
};

test('mark received offline asks who got the money', async () => {
  await setRules({ materialRelease: 'advance', vendorAdvancePercent: 0 });
  const unanswered = await markedOffline();
  assert.strictEqual((await unanswered.mark({ method: 'offline' })).statusCode, 400, 'a vendor is on the job, so it has to be said');
  assert.strictEqual((await unanswered.mark({ receivedBy: 'someone' })).statusCode, 400);
  assert.strictEqual((await PaintingJob.findById(unanswered.job._id)).advance.status, 'pending');

  for (const receivedBy of ['admin', 'vendor']) {
    const { vendor, job, mark } = await markedOffline();
    assert.strictEqual((await mark({ method: 'offline', receivedBy })).statusCode, 200);
    const paid = await PaintingJob.findById(job._id);
    assert.strictEqual(paid.advance.receivedBy, receivedBy);
    // admin has it: the material money can go to the vendor now; the vendor has it: nothing to add
    assert.strictEqual((await walletOf(vendor)).earnings, receivedBy === 'admin' ? 5000 : 0);

    await PaintingJob.updateOne({ _id: job._id }, { $set: { status: 'COMPLETED', 'balance.status': 'pending' } });
    assert.strictEqual((await mark({ method: 'offline', receivedBy }, 'balance')).statusCode, 200);
    const done = (await PaintingJob.findById(job._id)).payout;
    const wallet = await walletOf(vendor);
    if (receivedBy === 'admin') {
      assert.deepStrictEqual([done.heldByPlatform, done.heldByVendor, done.adminDue], [job.totalAmount, 0, 0]);
      assert.strictEqual(wallet.earnings, r2(done.vendorNet + MATERIAL), 'admin pays the vendor earning + material');
    } else {
      assert.deepStrictEqual([done.heldByPlatform, done.heldByVendor, done.creditedToWallet], [0, job.totalAmount, 0]);
      assert.strictEqual(wallet.dues, r2(job.totalAmount - done.vendorNet - MATERIAL), 'the vendor owes admin the rest');
    }
  }
  await setRules({ materialRelease: 'completion' });
});

test('exterior colours: an Exterior-tab paint has its own, a brand tier offers the brand colours', async () => {
  const catalog = require('../controllers/adminControllers/paintingCatalogController');
  const made = await call(catalog.createExteriorPaint, { user: {}, body: { name: 'Apex Ultima', ratePerSqft: 7, labourRatePerSqft: 8, packs: [{ size: 1, unit: 'L', coverageSqft: 100 }], colors: [
    { name: 'Terracotta', code: 'TR1', hex: '#b55a30', ratePerSqft: 3 }, { name: 'Old Grey', code: 'GR1', status: false }
  ] } });
  assert.strictEqual(made.statusCode, 201, JSON.stringify(made.body));
  const paintId = String(made.body.data._id);
  const colourId = String(made.body.data.colors[0]._id);
  const dup = await call(catalog.updateExteriorPaint, { params: { id: paintId }, user: {}, body: { colors: [{ name: 'A', code: 'X1' }, { name: 'B', code: 'x1' }] } });
  assert.strictEqual(dup.statusCode, 400);
  const noCode = await call(catalog.updateExteriorPaint, { params: { id: paintId }, user: {}, body: { colors: [{ name: 'A' }] } });
  assert.strictEqual(noCode.statusCode, 400);
  // saving the paint again with the same colour keeps its id
  const again = await call(catalog.updateExteriorPaint, { params: { id: paintId }, user: {}, body: { colors: made.body.data.colors } });
  assert.strictEqual(String(again.body.data.colors[0]._id), colourId);

  const seen = (await call(getExtras, { user: { id: new mongoose.Types.ObjectId() } })).body.data.exteriorPaints;
  assert.deepStrictEqual(seen.find((p) => String(p._id) === paintId).colors.map((c) => c.name), ['Terracotta'], 'a hidden shade is not offered');
  assert.ok(seen.find((p) => String(p._id) === tierId).colors.some((c) => c.name === 'Blue'));

  const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');
  const out = await buildSimpleQuoteInputs([
    { name: 'Exterior', blockType: 'EXTERIOR', scope: 'EXTERIOR', exteriorPaintId: paintId, walls: [wall('Front', 10, 10, { colorId: colourId, paintCoats: 2 }), wall('Back', 10, 10, { colorId: blueId, paintCoats: 2 })] },
    { name: 'Exterior 2', blockType: 'EXTERIOR', scope: 'EXTERIOR', exteriorPaintId: tierId, walls: [wall('Side', 10, 10, { colorId: blueId, paintCoats: 2 })] }
  ], await PaintingRateCard.getCard());
  const [own, ofBrand] = out.rooms;
  assert.deepStrictEqual([own.walls[0].colorName, own.walls[0].colorCost, own.cost.colour], ['Terracotta', 300, 300]);
  assert.strictEqual(own.walls[1].colorId, null, 'a colour of another paint is dropped');
  assert.deepStrictEqual([ofBrand.walls[0].colorName, ofBrand.cost.colour], ['Blue', 400]);
  const names = out.materialList.rows.filter((r) => r.group === 'paint').map((r) => r.name).sort();
  assert.deepStrictEqual(names, ['Apex Ultima', 'Apex Ultima – Terracotta (TR1)', 'Asian Paint Economy – Blue (BL1)']);
});

test('the vendor gets the list and the amount; the customer sees neither', async () => {
  const { vendor, user, job } = await pay('online');
  const asVendor = await call(jobs.vendorGet, { params: { id: String(job._id) }, user: { id: vendor._id } });
  assert.strictEqual(asVendor.body.data.materialAmount, MATERIAL);
  assert.ok(asVendor.body.data.quotationId.materialList.rows.length > 0);
  const asUser = await call(jobs.userList, { user: { id: user._id }, query: {} });
  assert.strictEqual(asUser.body.data[0].materialAmount, undefined);
});
