const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const PaintingConsultation = require('../models/PaintingConsultation');
const PaintingQuotation = require('../models/PaintingQuotation');
const PaintBrand = require('../models/PaintBrand');
const PaintApplicationMethod = require('../models/PaintApplicationMethod');
const ExteriorPaint = require('../models/ExteriorPaint');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const adminPainting = require('../controllers/adminControllers/paintingController');
const adminCatalog = require('../controllers/adminControllers/paintingCatalogController');
const { createQuotation, updateQuotation, getQuotationByConsultationId } = require('../controllers/vendorControllers/paintingQuotationController');
const { getBrandsForVendor, getExtras } = require('../controllers/vendorControllers/paintingQuotationController');
const { settlementOf } = require('../services/paintingJobService');

/**
 * The whole new painting flow, end to end:
 *   admin adds the application methods (Roller / Spray), a brand that is for Roller only with its
 *   labour rates, and an exterior paint with its own paint + labour rate
 *   -> the vendor sees them, prices a room (putty 2 coats, primer 1, paint 2) and an "Add exterior"
 *      block (two faces, putty 1 coat, paint 2)
 *   -> paint, putty and primer are charged as material, the labour as its own lines (area x coats)
 *   -> the vendor's payout for the job is exactly that labour.
 */
let mongod;
const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const call = async (fn, req) => { const r = res(); await fn(req, r); return r; };

test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-labour-e2e' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('roller/spray + brand labour + exterior block: bill, labour lines and the vendor payout', async () => {
  const vendor = await Vendor.create({ name: 'Painter', phone: ph(), approvalStatus: 'approved', isActive: true });
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const consultation = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, status: 'INSPECTION_IN_PROGRESS', propertyType: '2BHK', address: { fullAddress: 'x', city: 'Indore' } });

  // ── admin: the two main categories ──
  const roller = await call(adminCatalog.createApplicationMethod, { body: { name: 'Roller' }, user: {} });
  const spray = await call(adminCatalog.createApplicationMethod, { body: { name: 'Spray' }, user: {} });
  assert.strictEqual(roller.statusCode, 201, JSON.stringify(roller.body));
  const rollerId = String(roller.body.data._id);
  const sprayId = String(spray.body.data._id);
  const dup = await call(adminCatalog.createApplicationMethod, { body: { name: 'roller' }, user: {} });
  assert.strictEqual(dup.statusCode, 400, 'the same method cannot be added twice');

  // ── admin: putty / primer material rates (the same inside and outside) ──
  const card = await call(adminPainting.updateRateCard, { body: { puttySingleRate: 5, puttyDoubleRate: 9, primerSingleRate: 4, gstPercentage: 18 }, user: {} });
  assert.strictEqual(card.body.success, true, JSON.stringify(card.body));
  assert.ok(!('vendorProfitPercent' in card.body.data), 'the % payout setting is gone');

  // ── admin: a brand for Roller only — tier rate is the PAINT, labour is its own block ──
  const brandRes = await call(adminPainting.createBrand, {
    body: {
      name: 'Asian Paints',
      tiers: [{ name: 'Premium', ratePerSqft: 20, packs: [{ size: 1, unit: 'L', coverageSqft: 200 }] }],
      applicationMethodIds: [rollerId],
      labour: { ratePerSqft: 8 }
    },
    user: {}
  });
  assert.strictEqual(brandRes.statusCode, 201, JSON.stringify(brandRes.body));
  const brand = await PaintBrand.findById(brandRes.body.data._id).lean();
  assert.deepStrictEqual(brand.applicationMethodIds.map(String), [rollerId]);
  assert.strictEqual(brand.labour.ratePerSqft, 8, 'one labour rate for putty, primer and paint');
  const tierId = String(brand.tiers[0]._id);

  // ── admin: an exterior paint with its own paint + labour rate ──
  const extRes = await call(adminCatalog.createExteriorPaint, { body: { name: 'Apex Exterior', ratePerSqft: 15, labourRatePerSqft: 10, packs: [{ size: 1, unit: 'L', coverageSqft: 100 }] }, user: {} });
  assert.strictEqual(extRes.statusCode, 201, JSON.stringify(extRes.body));
  const extPaintId = String(extRes.body.data._id);

  // ── the vendor sees the methods, the brand's labour and the exterior paints ──
  const brandsSeen = await call(getBrandsForVendor, { user: { id: vendor._id }, query: {} });
  assert.deepStrictEqual(brandsSeen.body.methods.map((m) => m.name).sort(), ['Roller', 'Spray']);
  assert.deepStrictEqual(brandsSeen.body.data[0].applicationMethodIds, [rollerId]);
  assert.strictEqual(brandsSeen.body.data[0].labour.ratePerSqft, 8);
  const extrasSeen = await call(getExtras, { user: { id: vendor._id } });
  assert.deepStrictEqual(extrasSeen.body.data.exteriorPaints.map((p) => [p.name, p.ratePerSqft, p.labourRatePerSqft]), [['Apex Exterior', 15, 10]]);

  // ── the vendor's quotation: one room + the exterior block ──
  const wall = (name, w, h, extra) => ({ name, width: w, height: h, paintingRequired: true, deductions: {}, ...extra });
  const rooms = [
    {
      name: 'Hall', scope: 'INTERIOR', brandId: String(brand._id), tierId, finishMode: 'WALL',
      walls: [wall('W1', 10, 10, { puttyCoats: 2, primerCoats: 1, paintCoats: 2 })]           // 100 sq ft
    },
    {
      name: 'Exterior', blockType: 'EXTERIOR', scope: 'EXTERIOR', exteriorPaintId: extPaintId, finishMode: 'WALL',
      walls: [wall('Front', 20, 10, { puttyCoats: 1, paintCoats: 2 }), wall('Back', 20, 10, { puttyCoats: 1, paintCoats: 2 })] // 400 sq ft
    }
  ];
  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: { consultationId: String(consultation._id), rooms, applicationMethodId: rollerId, discount: { type: 'NONE', value: 0 } }
  });
  assert.ok([200, 201].includes(created.statusCode), JSON.stringify(created.body));
  assert.deepStrictEqual(created.body.unpricedRooms, [], 'both blocks are priced');

  const q = await PaintingQuotation.findOne({ consultationId: consultation._id }).lean();
  const [hall, ext] = q.rooms;

  // the method is snapshotted on the quote
  assert.strictEqual(q.applicationMethod.name, 'Roller');
  assert.strictEqual(q.applicationMethod.labourRatePerSqft, 8);

  // room: paint 100x20, putty 100x9 (2-coat rate), primer 100x4,
  //       labour (one rate, ₹8) paint 100x2x8, putty 100x2x8, primer 100x1x8
  assert.strictEqual(hall.cost.paint, 2000);
  assert.strictEqual(hall.cost.putty, 900);
  assert.strictEqual(hall.cost.primer, 400);
  assert.strictEqual(hall.cost.labourPaint, 1600);
  assert.strictEqual(hall.cost.labourPutty, 1600);
  assert.strictEqual(hall.cost.labourPrimer, 800);
  assert.strictEqual(hall.cost.total, 7300);
  assert.strictEqual(hall.walls[0].labourCost, 4000, 'the wall carries its own labour');

  // exterior block: paint 400x15, putty 400x5 (1 coat), labour paint 400x2x10 (the exterior
  //                 paint's own rate), labour putty 400x1x8 (the brand's rate — same inside and out)
  assert.strictEqual(ext.blockType, 'EXTERIOR');
  assert.strictEqual(ext.scope, 'EXTERIOR');
  assert.strictEqual(String(ext.exteriorPaintId), extPaintId);
  assert.strictEqual(ext.sqft, 400);
  assert.deepStrictEqual([ext.pricing.brandName, ext.pricing.tierName, ext.pricing.ratePerSqft, ext.pricing.cost], ['Apex Exterior', 'Exterior', 15, 6000]);
  assert.strictEqual(ext.cost.putty, 2000);
  assert.strictEqual(ext.cost.labourPaint, 8000);
  assert.strictEqual(ext.cost.labourPutty, 3200);
  assert.strictEqual(ext.cost.total, 19200);

  // the bill: every labour line is on it, and the total is the two blocks together
  const titles = q.additionalCharges.map((c) => c.title);
  for (const t of ['Asian Paints Premium – Interior', 'Apex Exterior – Exterior paint', 'Labour – paint (Roller)', 'Labour – putty', 'Labour – primer', 'Labour – Apex Exterior (exterior)']) {
    assert.ok(titles.includes(t), `missing bill line "${t}" in ${titles.join(' | ')}`);
  }
  assert.strictEqual(q.summary.grandTotal, 26500);
  assert.strictEqual(q.categoryBreakdown.interiors, 2000 + 1600, 'interior paint + its labour');
  assert.strictEqual(q.categoryBreakdown.exteriors, 6000 + 8000, 'exterior paint + its labour');
  assert.strictEqual(q.categoryBreakdown.others, 900 + 400 + 2000 + 1600 + 800 + 3200, 'putty / primer material and their labour');

  // labour summary = what the vendor earns
  assert.strictEqual(q.labourSummary.paint, 1600);
  assert.strictEqual(q.labourSummary.putty, 1600 + 3200);
  assert.strictEqual(q.labourSummary.primer, 800);
  assert.strictEqual(q.labourSummary.exterior, 8000);
  assert.strictEqual(q.labourSummary.total, 15200);
  assert.strictEqual(q.labourSummary.methodName, 'Roller');

  // the material list has both paints (and the customer still never gets it — see paintingRoomWiseE2E)
  assert.ok(q.materialList.rows.some((r) => r.name === 'Apex Exterior' && r.areaSqft === 800), 'exterior paint material = area x coats');

  // ── the vendor reopens the draft and resends it: the method and the exterior block come back,
  //    and re-pricing the rooms exactly as the app loaded them changes nothing ──
  const reopened = await call(getQuotationByConsultationId, { params: { consultationId: String(consultation._id) }, user: { id: vendor._id } });
  const draft = reopened.body.data;
  assert.strictEqual(String(draft.applicationMethod.methodId), rollerId, 'the method is restored');
  const draftExt = draft.rooms.find((r) => r.blockType === 'EXTERIOR');
  assert.ok(draftExt && String(draftExt.exteriorPaintId) === extPaintId, 'the exterior block is restored with its paint');
  assert.strictEqual((draftExt.walls || []).length, 2);

  const edited = await call(updateQuotation, {
    params: { id: String(draft._id) },
    user: { id: vendor._id },
    body: {
      rooms: JSON.parse(JSON.stringify(draft.rooms)),
      applicationMethodId: rollerId,
      discount: { type: 'NONE', value: 0 }
    }
  });
  assert.ok([200, 201].includes(edited.statusCode), JSON.stringify(edited.body));
  const q2 = await PaintingQuotation.findById(draft._id).lean();
  assert.strictEqual(q2.summary.grandTotal, 26500, 'resending the same draft does not move the price');
  assert.strictEqual(q2.labourSummary.total, 15200);
  assert.strictEqual(q2.rooms.find((r) => r.blockType === 'EXTERIOR').cost.total, 19200);

  // ── the payout: the vendor gets the labour, not a % of the bill ──
  const job = { totalAmount: q.summary.grandTotal, labourAmount: q.labourSummary.total, advance: {}, balance: {}, status: 'COMPLETED', payout: {} };
  const s = await settlementOf(job, { quotation: q, vendor });
  assert.strictEqual(s.vendor.share, 15200, 'the vendor share is the labour on the quote');
  assert.strictEqual(s.vendor.labour, 15200);
  assert.strictEqual(s.material, 26500 - 15200, 'the paint, putty and primer are material, passed to the vendor for the shop');
  assert.strictEqual(s.platform.share, 0, 'with 100% of the labour to the vendor and nothing but material besides, nothing is left');
  assert.strictEqual(s.vendor.percent, Math.round((15200 * 100 / 26500) * 100) / 100);
  assert.ok(s.vendor.netPayout > 0 && s.vendor.netPayout <= 15200, 'the vendor net is the labour minus their tax / TDS');

  // a quote with no labour (made before this flow) pays the vendor nothing — never a guessed %
  const old = await settlementOf({ totalAmount: 1000, advance: {}, balance: {}, status: 'COMPLETED', payout: {} }, { quotation: null, vendor });
  assert.strictEqual(old.vendor.share, 0);
  assert.strictEqual(old.platform.share, 1000);
});

test('a brand whose labour rate admin has not set: the paint is charged, the labour is not', async () => {
  const vendor = await Vendor.create({ name: 'Painter 2', phone: ph(), approvalStatus: 'approved', isActive: true });
  const user = await User.create({ name: 'Cust 2', phone: ph(), isActive: true });
  const consultation = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, status: 'INSPECTION_IN_PROGRESS', propertyType: '1BHK', address: { fullAddress: 'y', city: 'Indore' } });
  const roller = await PaintApplicationMethod.findOne({ name: 'Roller' }).lean();
  const spray = await PaintApplicationMethod.findOne({ name: 'Spray' }).lean();
  const brand = await PaintBrand.create({
    name: 'No Labour Paints', code: 'NOLABOUR',
    tiers: [{ name: 'Basic', ratePerSqft: 10 }],
    applicationMethodIds: [spray._id]
  });

  const created = await call(createQuotation, {
    user: { id: vendor._id },
    body: {
      consultationId: String(consultation._id),
      applicationMethodId: String(roller._id),
      rooms: [{ name: 'Room', brandId: String(brand._id), tierId: String(brand.tiers[0]._id), finishMode: 'WALL', walls: [{ name: 'W1', width: 10, height: 10, paintingRequired: true, paintCoats: 2, puttyCoats: 1, deductions: {} }] }],
      discount: { type: 'NONE', value: 0 }
    }
  });
  assert.ok([200, 201].includes(created.statusCode), JSON.stringify(created.body));
  const q = await PaintingQuotation.findOne({ consultationId: consultation._id }).lean();
  assert.strictEqual(q.rooms[0].cost.paint, 1000, 'the paint is still charged');
  assert.strictEqual(q.rooms[0].cost.labourPaint, 0, 'no labour rate set = no labour charged');
  assert.strictEqual(q.rooms[0].cost.labourPutty, 0);
  assert.strictEqual(q.labourSummary.total, 0);
});

test('deleting an application method takes it off every brand', async () => {
  const method = await call(adminCatalog.createApplicationMethod, { body: { name: 'Brush' }, user: {} });
  const methodId = String(method.body.data._id);
  const brand = await PaintBrand.create({
    name: 'Brush Paints', code: 'BRUSHP', tiers: [{ name: 'Basic', ratePerSqft: 8 }],
    applicationMethodIds: [methodId], labour: { ratePerSqft: 5 }
  });
  const del = await call(adminCatalog.deleteApplicationMethod, { params: { id: methodId }, user: {} });
  assert.strictEqual(del.body.success, true, JSON.stringify(del.body));
  const after = await PaintBrand.findById(brand._id).lean();
  assert.deepStrictEqual(after.applicationMethodIds, []);
  assert.strictEqual(after.labour.ratePerSqft, 5, 'the brand keeps its labour rate');
  const list = await call(adminCatalog.getApplicationMethods, { query: {} });
  assert.ok(!list.body.data.some((m) => String(m._id) === methodId), 'it is no longer listed');
});
