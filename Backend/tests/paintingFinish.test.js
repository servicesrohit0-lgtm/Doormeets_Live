const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildSimpleQuoteInputs } = require('../utils/paintingSimpleCalculator');
const PaintBrand = require('../models/PaintBrand');
const PaintColor = require('../models/PaintColor');

let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'painting-finish-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('putty hath and wall colour are priced per wall from the rate card and the colour list', async () => {
  const brand = await PaintBrand.create({ name: 'Asian Paints', code: 'ASIAN', tiers: [{ name: 'Premium', ratePerSqft: 12 }] });
  const other = await PaintBrand.create({ name: 'Dulux', code: 'DULUX', tiers: [{ name: 'Premium', ratePerSqft: 14 }] });
  const sand = await PaintColor.create({ brandId: brand._id, name: 'Desert Sand', code: 'L123', hex: '#D7C4B0', ratePerSqft: 3 });
  const foreign = await PaintColor.create({ brandId: other._id, name: 'Dulux Blue', code: 'D9', ratePerSqft: 9 });
  const card = { puttySingleRate: 5, puttyDoubleRate: 9, deliveryCharge: 0, waterproofing: [], openingPaints: [] };

  const wall = (name, extra) => ({ name, width: 10, height: 10, paintingRequired: true, deductions: {}, ...extra });
  const out = await buildSimpleQuoteInputs([{
    name: 'Bedroom', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [
      wall('Wall 1', { puttyCoats: 2, colorId: sand._id }),   // 100 sqft: putty 9 + colour 3 + paint 12
      wall('Wall 2', { puttyCoats: 1 }),                       // 100 sqft: putty 5 + paint 12
      wall('Wall 3', { colorId: foreign._id }),                // another brand's colour is ignored
      wall('Wall 4', { paintingRequired: false, puttyCoats: 2 }) // not painted: no putty either
    ]
  }], card);

  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Putty – double hath'], 900);
  assert.strictEqual(lines['Putty – single hath'], 500);
  assert.strictEqual(lines['Colour – Desert Sand (L123)'], 300);
  assert.ok(!Object.keys(lines).some((t) => /Dulux Blue/.test(t)));
  assert.strictEqual(out.rooms[0].pricing.cost, 300 * 12, 'paint: 300 painted sqft x the tier rate');
  const w = out.rooms[0].walls;
  assert.strictEqual(w[0].puttyCost, 900); assert.strictEqual(w[0].colorCost, 300); assert.strictEqual(w[0].colorName, 'Desert Sand');
  assert.strictEqual(w[0].repairType, 'PUTTY');
  assert.strictEqual(w[2].colorName, ''); assert.strictEqual(w[3].puttyCost, 0);
  assert.strictEqual(out.categoryBreakdown.others, 900 + 500 + 300);
});

test('triple / 4+ hath putty, primer coats, seepage patches and the vendor add-ons are priced from the rate card', async () => {
  const brand = await PaintBrand.create({ name: 'Berger', code: 'BERGER', tiers: [{ name: 'Std', ratePerSqft: 10 }] });
  const rollerId = new mongoose.Types.ObjectId();
  const areaId = new mongoose.Types.ObjectId();
  const sealerId = new mongoose.Types.ObjectId();
  const card = {
    extraFinishes: [{ _id: sealerId, name: 'Sealer', singleRate: 3, doubleRate: 6, tripleRate: 9, isActive: true }],
    puttySingleRate: 5, puttyDoubleRate: 9, puttyTripleRate: 12, primerRate: 4, seepageRatePerSqft: 20, deliveryCharge: 0, waterproofing: [], openingPaints: [],
    vendorAddOns: [
      { _id: rollerId, name: 'Roller', price: 150, unit: 'FIXED', isActive: true },
      { _id: areaId, name: 'Masking', price: 2, unit: 'PER_SQFT', isActive: true },
      { _id: new mongoose.Types.ObjectId(), name: 'Hidden', price: 99, unit: 'FIXED', isActive: false }
    ]
  };
  const wall = (name, extra) => ({ name, width: 10, height: 10, paintingRequired: true, deductions: {}, ...extra });
  const out = await buildSimpleQuoteInputs([{
    name: 'Hall', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [wall('W1', { puttyCoats: 3, primerCoats: 2, extraCoats: { [String(sealerId)]: 3 } }), wall('W2', { puttyCoats: 4 })]
  }], card, {
    seepage: [{ label: 'Bathroom wall', width: 4, height: 2.5 }, { width: 0, height: 3 }],
    addOns: [{ addOnId: String(rollerId), qty: 3 }, { addOnId: String(areaId), qty: 9 }, { addOnId: 'nope', qty: 1 }]
  });
  const lines = Object.fromEntries(out.additionalChargesInput.map((c) => [c.title, c.amount]));
  assert.strictEqual(lines['Putty – triple hath'], 1200, '3 hath = its own rate');
  assert.strictEqual(lines['Putty – 4 hath'], (12 + 5) * 100, '4 hath = 3-hath rate + the 1-hath rate');
  assert.strictEqual(lines['Primer – double hath'], 100 * 4 * 2);
  assert.strictEqual(lines['Sealer – triple hath'], 100 * 9, 'an admin-added finish is priced by hath like putty');
  assert.strictEqual(lines['Seepage treatment'], 10 * 20, '4 x 2.5 sq ft at the admin rate; the empty patch is dropped');
  assert.strictEqual(lines.Roller, 450, 'fixed add-on x quantity');
  assert.strictEqual(lines.Masking, 400, 'per-sqft add-on x the painted area (200 sq ft)');
  assert.ok(!lines.Hidden);
  assert.strictEqual(out.vendorExtras.seepage.length, 1);
  assert.strictEqual(out.vendorExtras.addOns.length, 2);
});

test('material list: litres of paint, kg of putty / primer and door paint from the coverage of each pack', async () => {
  const packs = [{ size: 1, unit: 'L', coverageSqft: 200 }, { size: 0.5, unit: 'L', coverageSqft: 100 }, { size: 250, unit: 'ml', coverageSqft: 50 }];
  const brand = await PaintBrand.create({ name: 'Nerolac', code: 'NERO', tiers: [{ name: 'Premium', ratePerSqft: 12, packs }] });
  const enamelId = new mongoose.Types.ObjectId();
  const card = {
    puttySingleRate: 5, puttyDoubleRate: 9, puttyTripleRate: 12, primerRate: 4, deliveryCharge: 0, waterproofing: [],
    puttyPacks: [{ size: 1, unit: 'kg', coverageSqft: 20 }, { size: 500, unit: 'g', coverageSqft: 10 }],
    primerPacks: [{ size: 1, unit: 'L', coverageSqft: 100 }],
    openingPaints: [{ _id: enamelId, name: 'Enamel', pricePerSqft: 30, isActive: true, packs: [{ size: 1, unit: 'L', coverageSqft: 80 }] }]
  };
  const out = await buildSimpleQuoteInputs([{
    name: 'Hall', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id,
    walls: [{ name: 'W1', width: 10, height: 10, paintingRequired: true, puttyCoats: 2, primerCoats: 1, paintCoats: 2, deductions: { doors: [{ width: 4, height: 2.5, paintId: enamelId }] } }]
  }], card);
  const ml = out.materialList;
  const row = (k) => ml.rows.find((r) => r.key === k || r.group === k);
  // wall: 100 - door 10 = 90 sq ft painted
  const paint = row('paint');
  assert.strictEqual(paint.areaSqft, 180, '90 sq ft x 2 coats');
  assert.strictEqual(paint.exactQuantity, 0.9, '180 sq ft at 200 sq ft per litre');
  assert.deepStrictEqual(paint.packs.map((p) => `${p.count}x${p.label}`), ['1x1 L'], 'the least litres that cover 180 sq ft');
  assert.strictEqual(paint.quantity, 1);
  const putty = row('putty');
  assert.strictEqual(putty.areaSqft, 180, '90 sq ft x 2 hath');
  assert.strictEqual(putty.unit, 'kg'); assert.strictEqual(putty.exactQuantity, 9, '180 sq ft at 20 sq ft per kg'); assert.strictEqual(putty.quantity, 9);
  assert.strictEqual(row('primer').exactQuantity, 0.9); assert.strictEqual(row('primer').quantity, 1);
  const door = row('opening');
  assert.strictEqual(door.areaSqft, 10); assert.strictEqual(door.exactQuantity, 0.13, '10 sq ft at 80 sq ft per litre'); assert.strictEqual(door.quantity, 1);
  assert.ok(ml.totals.L > 0 && ml.totals.kg === 9);
});

test('material list: each tier (Economy / Premium / Luxury) uses its own coverage; 500 sq ft = 1 L + 500 ml tin = 1.5 L', async () => {
  const brand = await PaintBrand.create({
    name: 'Royale Co', code: 'ROYALE',
    tiers: [
      { name: 'Economy', ratePerSqft: 10, packs: [{ size: 1, unit: 'L', coverageSqft: 150 }] },
      { name: 'Luxury', ratePerSqft: 25, packs: [{ size: 1, unit: 'L', coverageSqft: 300 }, { size: 500, unit: 'ml', coverageSqft: 200 }] }
    ]
  });
  const [eco, lux] = brand.tiers;
  const wall = (name, w, h) => ({ name, width: w, height: h, paintingRequired: true, paintCoats: 1, deductions: {} });
  const out = await buildSimpleQuoteInputs([
    { name: 'Hall', scope: 'INTERIOR', brandId: brand._id, tierId: lux._id, walls: [wall('W1', 25, 20)] },     // 500 sq ft of Luxury
    { name: 'Kids', scope: 'INTERIOR', brandId: brand._id, tierId: eco._id, walls: [wall('W1', 10, 15)] }       // 150 sq ft of Economy
  ], { deliveryCharge: 0, waterproofing: [], openingPaints: [] });
  const byName = Object.fromEntries(out.materialList.rows.map((r) => [r.name, r]));
  const luxury = byName['Royale Co Luxury'];
  assert.strictEqual(luxury.areaSqft, 500);
  assert.deepStrictEqual(luxury.packs.map((p) => `${p.count}x${p.label}`), ['1x1 L', '1x500 ml']);
  assert.strictEqual(luxury.quantity, 1.5, 'one 1 L tin and one 500 ml tin = 1.5 L');
  const economy = byName['Royale Co Economy'];
  assert.strictEqual(economy.areaSqft, 150); assert.strictEqual(economy.quantity, 1, 'Economy uses its own coverage (150 sq ft per litre)');
  assert.strictEqual(out.materialList.totals.L, 2.5);
});

test('material list: a tier with no coverage set is listed with its area and flagged', async () => {
  const brand = await PaintBrand.create({ name: 'Plain', code: 'PLAIN', tiers: [{ name: 'Std', ratePerSqft: 9 }] });
  const out = await buildSimpleQuoteInputs([{ name: 'R', scope: 'INTERIOR', brandId: brand._id, tierId: brand.tiers[0]._id, walls: [{ name: 'W', width: 10, height: 10, paintingRequired: true, paintCoats: 2, deductions: {} }] }], { deliveryCharge: 0, waterproofing: [], openingPaints: [] });
  const r = out.materialList.rows[0];
  assert.strictEqual(r.areaSqft, 200); assert.strictEqual(r.coverageMissing, true); assert.strictEqual(r.quantity, null);
});

test('end to end: the vendor prices a quotation and the material list is saved on it (create, then edit)', async () => {
  const PaintingConsultation = require('../models/PaintingConsultation');
  const PaintingRateCard = require('../models/PaintingRateCard');
  const Vendor = require('../models/Vendor');
  const User = require('../models/User');
  const { createQuotation, updateQuotation } = require('../controllers/vendorControllers/paintingQuotationController');
  const PaintingQuotation = require('../models/PaintingQuotation');
  const ph = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
  const vendor = await Vendor.create({ name: 'Painter', phone: ph(), approvalStatus: 'approved', isActive: true });
  const user = await User.create({ name: 'Cust', phone: ph(), isActive: true });
  const consultation = await PaintingConsultation.create({ userId: user._id, vendorId: vendor._id, status: 'INSPECTION_IN_PROGRESS', propertyType: '2BHK', address: { fullAddress: 'x', city: 'Indore' } }).catch(async (e) => { throw new Error('consultation: ' + e.message); });
  const brand = await PaintBrand.create({ name: 'E2E Brand', code: 'E2E', tiers: [{ name: 'Luxury', ratePerSqft: 20, packs: [{ size: 1, unit: 'L', coverageSqft: 300 }, { size: 500, unit: 'ml', coverageSqft: 200 }] }] });
  const card = await PaintingRateCard.getCard();
  card.puttySingleRate = 5; card.puttyPacks = [{ size: 1, unit: 'kg', coverageSqft: 25 }]; await card.save();

  const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
  const rooms = (h) => [{ name: 'Hall', scope: 'INTERIOR', brandId: String(brand._id), tierId: String(brand.tiers[0]._id), walls: [{ name: 'W1', width: 25, height: h, paintingRequired: true, paintCoats: 1, puttyCoats: 1, deductions: {} }] }];
  const r1 = res();
  await createQuotation({ user: { id: vendor._id }, body: { consultationId: String(consultation._id), rooms: rooms(20), discount: { type: 'NONE', value: 0 } } }, r1);
  assert.ok([200, 201].includes(r1.statusCode), JSON.stringify(r1.body));
  const q = await PaintingQuotation.findOne({ consultationId: consultation._id });
  const paint = q.materialList.rows.find((r) => r.group === 'paint');
  assert.strictEqual(paint.areaSqft, 500);
  assert.strictEqual(paint.quantity, 1.5, 'saved on the quotation: 1 L + 500 ml');
  assert.strictEqual(q.materialList.rows.find((r) => r.group === 'putty').quantity, 20, '500 sq ft of putty at 25 sq ft per kg');

  const r2 = res();
  await updateQuotation({ user: { id: vendor._id }, params: { id: String(q._id) }, body: { rooms: rooms(10), discount: { type: 'NONE', value: 0 } } }, r2);
  assert.ok([200, 201].includes(r2.statusCode), JSON.stringify(r2.body));
  const q2 = await PaintingQuotation.findById(q._id);
  assert.strictEqual(q2.materialList.rows.find((r) => r.group === 'paint').areaSqft, 250, 'editing the quotation refreshes the list');
});

test('admin saves the coverage of a brand tier on its own; incomplete rows are refused', async () => {
  const { updateTierCoverage } = require('../controllers/adminControllers/paintingController');
  const brand = await PaintBrand.create({ name: 'Cover Co', code: 'COVER', tiers: [{ name: 'Economy', ratePerSqft: 8 }, { name: 'Luxury', ratePerSqft: 30 }] });
  const res = () => { const o = {}; o.status = (c) => { o.statusCode = c; return o; }; o.json = (b) => { o.body = b; o.statusCode = o.statusCode || 200; return o; }; return o; };
  const lux = brand.tiers[1];
  const ok = res();
  await updateTierCoverage({ params: { id: String(brand._id), tierId: String(lux._id) }, body: { packs: [{ size: 1, unit: 'L', coverageSqft: 300 }, { size: 500, unit: 'ml', coverageSqft: 200 }] }, user: {} }, ok);
  assert.strictEqual(ok.body.success, true);
  const after = await PaintBrand.findById(brand._id);
  assert.strictEqual(after.tiers[1].packs.length, 2, 'Luxury has its coverage');
  assert.strictEqual(after.tiers[0].packs.length, 0, 'Economy untouched');
  assert.strictEqual(after.tiers[1].ratePerSqft, 30, 'the price is untouched');
  const bad = res();
  await updateTierCoverage({ params: { id: String(brand._id), tierId: String(lux._id) }, body: { packs: [{ size: 1, unit: 'L', coverageSqft: '' }] }, user: {} }, bad);
  assert.strictEqual(bad.statusCode, 400);
  assert.strictEqual((await PaintBrand.findById(brand._id)).tiers[1].packs.length, 2, 'a refused save changes nothing');
});
